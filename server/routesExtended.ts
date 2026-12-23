import crypto from 'crypto';
import type { Express, RequestHandler } from 'express';
import * as XLSX from 'xlsx';
import {
  atualizarComponentesCurriculares,
  listarComponentesCurriculares,
  syncComponentesFromSupabase,
} from './dbComponentesCurriculares.ts';
import {
  atualizarFaixasINSS,
  atualizarFaixasRPPS,
  calcularDescontoPrevidenciario,
  listarFaixasINSS,
  listarFaixasRPPS,
  obterStatusMatrizes,
} from './dbMatrizesSupabase.ts';
import {
  recordAuditLog,
  requireAuth,
  requireRole,
  type AuthRequest,
} from './middleware/auth.ts';
import { extractTextFromPdfBuffer, memoryUpload, parseQiPdfBuffer } from './pdfExtractor.ts';
import { extractPdfData } from './parser.ts';
import { sortServidores } from './sortServidores.ts';
import { getSupabaseAdmin } from './supabase.ts';

function createSignatureHash(payload: Record<string, unknown>): string {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === 'PGRST205' ||
    err.code === '42P01' ||
    String(err.message || '').includes('Could not find the table') ||
    String(err.message || '').includes('does not exist')
  );
}

const SCHEMA_UPGRADE_MSG =
  'Esta funcionalidade requer a atualização das tabelas no Supabase. Copie e execute o script supabase/schema.sql no SQL Editor do Supabase.';

function wrapUpload(handler: RequestHandler): RequestHandler {
  return (req, res, next) => {
    handler(req, res, (err: unknown) => {
      if (err) {
        const msg = err instanceof Error ? err.message : 'Erro no envio do arquivo.';
        res.status(400).json({ error: msg });
        return;
      }
      next();
    });
  };
}

function formatMonthRef(extracted: Record<string, unknown>): string {
  const mesAno = String(extracted?.mes_referencia || extracted?.mesReferencia || '').trim();
  if (/^\d{4}-\d{2}$/.test(mesAno)) return mesAno;
  const br = mesAno.match(/^(\d{2})\/(\d{4})$/);
  if (br) return `${br[2]}-${br[1]}`;
  return new Date().toISOString().slice(0, 7);
}

export function registerExtendedRoutes(app: Express) {
  // Inicializa sincronização em memória de componentes curriculares (não bloqueante)
  void syncComponentesFromSupabase();

  // ============================================================================
  // EDIÇÃO INLINE DE SRES E ESCOLAS + ALLOWLIST DE PADRÕES DE PRAZO
  // ============================================================================
  app.patch(
    '/api/sres/:id',
    requireAuth,
    requireRole(['ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const { nome, codigo, cidade, superintendente, ativo } = req.body || {};
        const updates: Record<string, unknown> = {};
        if (typeof nome === 'string' && nome.trim()) updates.nome = nome.trim();
        if (codigo !== undefined) updates.codigo = typeof codigo === 'string' ? codigo.trim() || null : null;
        if (cidade !== undefined) updates.cidade = typeof cidade === 'string' ? cidade.trim() || null : null;
        if (superintendente !== undefined) {
          updates.superintendente =
            typeof superintendente === 'string' ? superintendente.trim() || null : null;
        }
        if (typeof ativo === 'boolean') updates.ativo = ativo;

        const supabase = getSupabaseAdmin();
        const { data, error } = await supabase
          .from('sres')
          .update(updates)
          .eq('id', req.params.id)
          .select('*')
          .single();

        if (error || !data) {
          res.status(400).json({ error: 'Não foi possível atualizar a SRE.' });
          return;
        }
        res.json({ sre: data });
      } catch (err) {
        console.error('[PATCH_SRE_ERROR]', err);
        res.status(500).json({ error: 'Erro ao atualizar SRE.' });
      }
    },
  );

  app.patch(
    '/api/escolas/:id',
    requireAuth,
    requireRole(['ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const { codigo_inep, nome, municipio, sre_id, ativo } = req.body || {};
        const updates: Record<string, unknown> = {};
        if (typeof codigo_inep === 'string' && codigo_inep.trim()) {
          updates.codigo_inep = codigo_inep.trim();
        }
        if (typeof nome === 'string' && nome.trim()) updates.nome = nome.trim();
        if (municipio !== undefined) {
          updates.municipio = typeof municipio === 'string' ? municipio.trim() || null : null;
        }
        if (sre_id !== undefined) updates.sre_id = sre_id || null;
        if (typeof ativo === 'boolean') updates.ativo = ativo;

        const supabase = getSupabaseAdmin();
        const { data, error } = await supabase
          .from('escolas')
          .update(updates)
          .eq('id', req.params.id)
          .select('*')
          .single();

        if (error || !data) {
          res.status(400).json({ error: 'Não foi possível atualizar a unidade escolar.' });
          return;
        }
        res.json({ escola: data });
      } catch (err) {
        console.error('[PATCH_ESCOLA_ERROR]', err);
        res.status(500).json({ error: 'Erro ao atualizar escola.' });
      }
    },
  );

  // ============================================================================
  // DELEGAÇÃO ESCOLAR (DIRETOR GERENCIA SECRETÁRIOS/EMISSORES DA PRÓPRIA ESCOLA)
  // ============================================================================
  app.get(
    '/api/school/team',
    requireAuth,
    requireRole(['DIRETOR', 'ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const user = req.authUser!;
        const targetEscolaId =
          user.perfil === 'ADMIN_SRE' && typeof req.query.escola_id === 'string'
            ? req.query.escola_id
            : user.escola_id;

        if (!targetEscolaId) {
          res.json({ members: [] });
          return;
        }

        const supabase = getSupabaseAdmin();
        let query = supabase
          .from('authorized_users')
          .select('*')
          .eq('escola_id', targetEscolaId)
          .order('created_at', { ascending: false });

        if (user.perfil === 'DIRETOR') {
          query = query.in('perfil', ['SECRETARIO', 'DIRETOR']);
        }

        const { data, error } = await query;
        if (error) {
          res.status(500).json({ error: 'Erro ao listar equipe escolar.' });
          return;
        }
        res.json({ members: data || [] });
      } catch (err) {
        console.error('[SCHOOL_TEAM_LIST_ERROR]', err);
        res.status(500).json({ error: 'Erro ao listar equipe escolar.' });
      }
    },
  );

  app.post(
    '/api/school/team',
    requireAuth,
    requireRole(['DIRETOR', 'ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const actor = req.authUser!;
        const { email, nome, masp, cpf, cargo, escola_id } = req.body || {};

        const targetEscolaId = actor.perfil === 'ADMIN_SRE' ? escola_id || actor.escola_id : actor.escola_id;
        if (!targetEscolaId) {
          res.status(400).json({ error: 'Nenhuma Unidade Escolar vinculada para delegação.' });
          return;
        }

        const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          res.status(400).json({ error: 'Informe um e-mail Google válido.' });
          return;
        }
        if (typeof nome !== 'string' || !nome.trim()) {
          res.status(400).json({ error: 'Informe o nome completo do servidor emissor.' });
          return;
        }

        const supabase = getSupabaseAdmin();
        const { data: escola } = await supabase
          .from('escolas')
          .select('id, sre_id')
          .eq('id', targetEscolaId)
          .maybeSingle();

        const { data: existing } = await supabase
          .from('authorized_users')
          .select('id')
          .eq('email', cleanEmail)
          .maybeSingle();

        if (existing) {
          res.status(409).json({ error: `O e-mail ${cleanEmail} já possui cadastro no sistema.` });
          return;
        }

        // Diretores delegam exclusivamente perfil SECRETARIO (Emissor Escolar)
        const assignedPerfil =
          actor.perfil === 'ADMIN_SRE' && req.body?.perfil === 'DIRETOR' ? 'DIRETOR' : 'SECRETARIO';

        const { data: created, error } = await supabase
          .from('authorized_users')
          .insert({
            email: cleanEmail,
            nome: nome.trim(),
            perfil: assignedPerfil,
            escola_id: targetEscolaId,
            sre_id: escola?.sre_id || actor.sre_id || null,
            masp: typeof masp === 'string' ? masp.trim() || null : null,
            cpf: typeof cpf === 'string' ? cpf.trim() || null : null,
            cargo: typeof cargo === 'string' ? cargo.trim() || 'Secretário Escolar' : 'Secretário Escolar',
            ativo: true,
            created_by: actor.email,
          })
          .select('*')
          .single();

        if (error) {
          res.status(500).json({ error: 'Erro ao cadastrar servidor na equipe escolar.' });
          return;
        }

        await recordAuditLog({
          actor_email: actor.email,
          actor_perfil: actor.perfil,
          acao: 'DELEGAR_EMISSOR_ESCOLAR',
          entidade: 'authorized_users',
          entidade_id: created.id,
          detalhes: { email: cleanEmail, escola_id: targetEscolaId, perfil: assignedPerfil },
        });

        res.status(201).json({ member: created });
      } catch (err) {
        console.error('[SCHOOL_TEAM_CREATE_ERROR]', err);
        res.status(500).json({ error: 'Erro interno ao delegar acesso escolar.' });
      }
    },
  );

  app.patch(
    '/api/school/team/:id',
    requireAuth,
    requireRole(['DIRETOR', 'ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const actor = req.authUser!;
        const { id } = req.params;
        const { ativo, nome, masp, cpf, cargo } = req.body || {};

        const supabase = getSupabaseAdmin();
        const { data: target } = await supabase
          .from('authorized_users')
          .select('*')
          .eq('id', id)
          .maybeSingle();

        if (!target) {
          res.status(404).json({ error: 'Membro não encontrado.' });
          return;
        }

        if (actor.perfil !== 'ADMIN_SRE') {
          if (target.escola_id !== actor.escola_id || target.perfil !== 'SECRETARIO') {
            res.status(403).json({ error: 'Sem permissão para alterar este usuário.' });
            return;
          }
        }

        const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (typeof ativo === 'boolean' && id !== actor.id) updates.ativo = ativo;
        if (typeof nome === 'string' && nome.trim()) updates.nome = nome.trim();
        if (masp !== undefined) updates.masp = typeof masp === 'string' ? masp.trim() || null : null;
        if (cpf !== undefined) updates.cpf = typeof cpf === 'string' ? cpf.trim() || null : null;
        if (cargo !== undefined) updates.cargo = typeof cargo === 'string' ? cargo.trim() || null : null;

        const { data: updated, error } = await supabase
          .from('authorized_users')
          .update(updates)
          .eq('id', id)
          .select('*')
          .single();

        if (error) {
          res.status(500).json({ error: 'Erro ao atualizar membro da equipe.' });
          return;
        }
        res.json({ member: updated });
      } catch (err) {
        console.error('[SCHOOL_TEAM_PATCH_ERROR]', err);
        res.status(500).json({ error: 'Erro ao atualizar equipe.' });
      }
    },
  );

  // ============================================================================
  // UPLOAD DE PDF (EXTRAÇÃO AUTOMÁTICA SISAP/SYSAP) & UNIFICAÇÃO — QI / OCORRÊNCIA
  // ============================================================================
  const handlePdfBatchUpload = (tableName: 'guias_qi' | 'guias_ocorrencia'): RequestHandler =>
    async (req: AuthRequest, res) => {
      try {
        const user = req.authUser!;
        const files = (req.files as Express.Multer.File[]) || [];
        if (files.length === 0) {
          res.status(400).json({ error: 'Envie ao menos um arquivo PDF.' });
          return;
        }

        const targetEscolaId =
          user.perfil === 'ADMIN_SRE'
            ? (typeof req.body?.escola_id === 'string' && req.body.escola_id) || user.escola_id
            : user.escola_id;

        if (!targetEscolaId) {
          res.status(400).json({
            error: 'Vincule uma Unidade Escolar antes de importar PDFs.',
          });
          return;
        }

        const supabase = getSupabaseAdmin();
        if (user.perfil !== 'ADMIN_SRE') {
          const settingKey =
            tableName === 'guias_qi' ? 'janela_qi_aberta' : 'janela_ocorrencia_aberta';
          const { data: setting } = await supabase
            .from('system_settings')
            .select('value')
            .eq('key', settingKey)
            .maybeSingle();
          if (setting && setting.value === 'false') {
            res.status(403).json({
              error: 'A janela de envio deste módulo está fechada pela administração.',
            });
            return;
          }
        }

        const { data: escola } = await supabase
          .from('escolas')
          .select('id, sre_id')
          .eq('id', targetEscolaId)
          .maybeSingle();

        const created: unknown[] = [];
        const errors: { file: string; reason: string }[] = [];

        for (const file of files) {
          try {
            const parsed = await parseQiPdfBuffer(file.buffer, file.originalname);
            const mesReferencia =
              (typeof req.body?.mes_referencia === 'string' && req.body.mes_referencia.trim()) ||
              formatMonthRef(parsed.extracted as Record<string, unknown>);
            const prefix = tableName === 'guias_qi' ? 'QI' : 'OC';
            const numeroLote = `${prefix}-${mesReferencia.replace(/[^0-9]/g, '')}-${Math.floor(
              1000 + Math.random() * 9000,
            )}`;

            const basePayload: Record<string, unknown> = {
              numero_lote: numeroLote,
              escola_id: targetEscolaId,
              sre_id: escola?.sre_id || user.sre_id || null,
              mes_referencia: mesReferencia,
              status: 'EM_PREENCHIMENTO',
              servidores:
                parsed.servidores.length > 0
                  ? parsed.servidores
                  : [
                      {
                        id: crypto.randomUUID(),
                        masp: '',
                        adm: '01',
                        nome: 'CONFERIR EXTRAÇÃO PDF',
                        cargo: 'PEB',
                        cod_sit_ex: '01',
                        cod_sit_af: '',
                        periodo_inicio: '',
                        periodo_fim: '',
                        aulas_mensais: 108,
                        dias: 30,
                        informacoes: parsed.rawText.slice(0, 600),
                      },
                    ],
              observacoes: `Importado de PDF: ${file.originalname}`,
              created_by_email: user.email,
            };

            // Tenta inserir colunas estendidas se já existirem no schema
            let insertRes = await supabase
              .from(tableName)
              .insert({
                ...basePayload,
                origem_tipo: 'PDF',
                raw_text: parsed.rawText,
              })
              .select('*')
              .single();

            if (insertRes.error && String(insertRes.error.message || '').includes('column')) {
              insertRes = await supabase
                .from(tableName)
                .insert(basePayload)
                .select('*')
                .single();
            }

            if (insertRes.error) {
              if (isMissingTableError(insertRes.error)) {
                res.status(400).json({ error: SCHEMA_UPGRADE_MSG });
                return;
              }
              errors.push({ file: file.originalname, reason: insertRes.error.message });
            } else {
              created.push(insertRes.data);
              await recordAuditLog({
                actor_email: user.email,
                actor_perfil: user.perfil,
                acao: `IMPORTAR_PDF_${tableName.toUpperCase()}`,
                entidade: tableName,
                entidade_id: insertRes.data.id,
                detalhes: {
                  arquivo: file.originalname,
                  servidores_extraidos: parsed.servidores.length,
                },
              });
            }
          } catch (fileErr) {
            errors.push({
              file: file.originalname,
              reason: fileErr instanceof Error ? fileErr.message : 'Falha ao ler PDF.',
            });
          }
        }

        res.status(created.length > 0 ? 201 : 400).json({ created, errors });
      } catch (err) {
        console.error('[PDF_BATCH_UPLOAD_ERROR]', err);
        res.status(500).json({ error: 'Erro ao processar upload de PDF.' });
      }
    };

  app.post(
    '/api/guias-qi/upload-pdf',
    requireAuth,
    requireRole(['SECRETARIO', 'DIRETOR', 'ADMIN_SRE']),
    wrapUpload(memoryUpload.array('pdfs', 10)),
    handlePdfBatchUpload('guias_qi'),
  );

  app.post(
    '/api/guias-ocorrencia/upload-pdf',
    requireAuth,
    requireRole(['SECRETARIO', 'DIRETOR', 'ADMIN_SRE']),
    wrapUpload(memoryUpload.array('pdfs', 10)),
    handlePdfBatchUpload('guias_ocorrencia'),
  );

  const handleUnificar = (tableName: 'guias_qi' | 'guias_ocorrencia'): RequestHandler =>
    async (req: AuthRequest, res) => {
      try {
        const user = req.authUser!;
        const { ids, mes_referencia, numero_lote } = req.body || {};
        if (!Array.isArray(ids) || ids.length < 2) {
          res.status(400).json({ error: 'Selecione ao menos 2 guias para unificar.' });
          return;
        }

        const supabase = getSupabaseAdmin();
        const { data: guias, error } = await supabase
          .from(tableName)
          .select('*')
          .in('id', ids);

        if (error) {
          if (isMissingTableError(error)) {
            res.status(400).json({ error: SCHEMA_UPGRADE_MSG });
            return;
          }
          res.status(500).json({ error: 'Erro ao consultar guias selecionadas.' });
          return;
        }

        if (!guias || guias.length < 2) {
          res.status(400).json({ error: 'Guias selecionadas não localizadas.' });
          return;
        }

        const escolaIds = new Set(guias.map((g) => g.escola_id));
        if (escolaIds.size > 1) {
          res.status(400).json({ error: 'Só é possível unificar guias da mesma Unidade Escolar.' });
          return;
        }

        const escolaId = guias[0].escola_id;
        if (user.perfil !== 'ADMIN_SRE' && escolaId !== user.escola_id) {
          res.status(403).json({ error: 'Sem permissão para unificar guias de outra escola.' });
          return;
        }

        const mergedServidores = sortServidores(
          guias.flatMap((g) => (Array.isArray(g.servidores) ? g.servidores : [])),
        );

        const mesFinal =
          (typeof mes_referencia === 'string' && mes_referencia.trim()) ||
          guias[0].mes_referencia ||
          new Date().toISOString().slice(0, 7);
        const prefix = tableName === 'guias_qi' ? 'QI-UNIF' : 'OC-UNIF';
        const loteCode =
          (typeof numero_lote === 'string' && numero_lote.trim()) ||
          `${prefix}-${mesFinal.replace(/[^0-9]/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

        const basePayload: Record<string, unknown> = {
          numero_lote: loteCode,
          escola_id: escolaId,
          sre_id: guias[0].sre_id || user.sre_id || null,
          mes_referencia: mesFinal,
          status: 'EM_PREENCHIMENTO',
          servidores: mergedServidores,
          observacoes: `Lote unificado a partir de: ${guias.map((g) => g.numero_lote).join(', ')}`,
          created_by_email: user.email,
        };

        let insertRes = await supabase
          .from(tableName)
          .insert({
            ...basePayload,
            origem_tipo: 'UNIFICADA',
            is_unified: true,
            unified_from_ids: ids,
          })
          .select('*')
          .single();

        if (insertRes.error && String(insertRes.error.message || '').includes('column')) {
          insertRes = await supabase.from(tableName).insert(basePayload).select('*').single();
        }

        if (insertRes.error || !insertRes.data) {
          res.status(500).json({ error: 'Erro ao criar guia unificada.' });
          return;
        }

        await recordAuditLog({
          actor_email: user.email,
          actor_perfil: user.perfil,
          acao: `UNIFICAR_${tableName.toUpperCase()}`,
          entidade: tableName,
          entidade_id: insertRes.data.id,
          detalhes: { origem_ids: ids, total_servidores: mergedServidores.length },
        });

        res.status(201).json({ guia: insertRes.data });
      } catch (err) {
        console.error('[UNIFICAR_ERROR]', err);
        res.status(500).json({ error: 'Erro interno ao unificar guias.' });
      }
    };

  app.post(
    '/api/guias-qi/unificar',
    requireAuth,
    requireRole(['SECRETARIO', 'DIRETOR', 'ADMIN_SRE']),
    handleUnificar('guias_qi'),
  );

  app.post(
    '/api/guias-ocorrencia/unificar',
    requireAuth,
    requireRole(['SECRETARIO', 'DIRETOR', 'ADMIN_SRE']),
    handleUnificar('guias_ocorrencia'),
  );

  // ============================================================================
  // GUIAS DE OCORRÊNCIA + REQUERIMENTOS
  // ============================================================================
  app.get('/api/guias-ocorrencia', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const supabase = getSupabaseAdmin();

      let query = supabase
        .from('guias_ocorrencia')
        .select('*')
        .order('created_at', { ascending: false });

      if (user.perfil === 'DIRETOR' || user.perfil === 'SECRETARIO') {
        if (!user.escola_id) {
          res.json({ guias: [], schemaPending: false });
          return;
        }
        query = query.eq('escola_id', user.escola_id);
      } else if (user.perfil === 'TAXADOR' && user.sre_id) {
        query = query.eq('sre_id', user.sre_id);
      }

      const [{ data: guias, error }, { data: escolas }, { data: sres }] = await Promise.all([
        query,
        supabase.from('escolas').select('id, nome, codigo_inep, municipio'),
        supabase.from('sres').select('id, nome'),
      ]);

      if (error) {
        if (isMissingTableError(error)) {
          res.json({ guias: [], schemaPending: true });
          return;
        }
        res.status(500).json({ error: 'Erro ao listar Guias de Ocorrência.' });
        return;
      }

      const escolaMap = new Map((escolas || []).map((e) => [e.id, e]));
      const sreMap = new Map((sres || []).map((s) => [s.id, s]));

      const enriched = (guias || []).map((g) => {
        const esc = g.escola_id ? escolaMap.get(g.escola_id) : null;
        const sre = g.sre_id ? sreMap.get(g.sre_id) : null;
        return {
          ...g,
          escola_nome: esc?.nome || 'Unidade Escolar não vinculada',
          escola_codigo: esc?.codigo_inep || '—',
          escola_municipio: esc?.municipio || '—',
          sre_nome: sre?.nome || '—',
        };
      });

      res.json({ guias: enriched, schemaPending: false });
    } catch (err) {
      console.error('[LIST_OCORRENCIA_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao listar Guias de Ocorrência.' });
    }
  });

  app.post(
    '/api/guias-ocorrencia',
    requireAuth,
    requireRole(['SECRETARIO', 'DIRETOR', 'ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const user = req.authUser!;
        const { numero_lote, mes_referencia, servidores, observacoes, escola_id } = req.body || {};
        const targetEscolaId =
          user.perfil === 'ADMIN_SRE' ? escola_id || user.escola_id : user.escola_id;

        if (!targetEscolaId) {
          res.status(400).json({
            error: 'Sua conta precisa estar vinculada a uma Unidade Escolar.',
          });
          return;
        }

        if (!mes_referencia || !Array.isArray(servidores) || servidores.length === 0) {
          res.status(400).json({
            error: 'Informe o mês de referência e ao menos um servidor.',
          });
          return;
        }

        const supabase = getSupabaseAdmin();
        if (user.perfil !== 'ADMIN_SRE') {
          const { data: setting } = await supabase
            .from('system_settings')
            .select('value')
            .eq('key', 'janela_ocorrencia_aberta')
            .maybeSingle();
          if (setting && setting.value === 'false') {
            res.status(403).json({
              error: 'A janela de lançamento de Ocorrências está fechada pela administração.',
            });
            return;
          }
        }

        const { data: escola } = await supabase
          .from('escolas')
          .select('id, sre_id')
          .eq('id', targetEscolaId)
          .maybeSingle();

        const loteCode =
          typeof numero_lote === 'string' && numero_lote.trim()
            ? numero_lote.trim()
            : `OC-${String(mes_referencia).replace(/[^0-9]/g, '')}-${Math.floor(
                1000 + Math.random() * 9000,
              )}`;

        const { data: created, error } = await supabase
          .from('guias_ocorrencia')
          .insert({
            numero_lote: loteCode,
            escola_id: targetEscolaId,
            sre_id: escola?.sre_id || user.sre_id || null,
            mes_referencia: String(mes_referencia).trim(),
            status: 'EM_PREENCHIMENTO',
            servidores: sortServidores(servidores),
            observacoes: typeof observacoes === 'string' ? observacoes.trim() || null : null,
            created_by_email: user.email,
          })
          .select('*')
          .single();

        if (error) {
          if (isMissingTableError(error)) {
            res.status(400).json({ error: SCHEMA_UPGRADE_MSG });
            return;
          }
          res.status(500).json({ error: 'Erro ao salvar Guia de Ocorrência.' });
          return;
        }

        await recordAuditLog({
          actor_email: user.email,
          actor_perfil: user.perfil,
          acao: 'CRIAR_GUIA_OCORRENCIA',
          entidade: 'guias_ocorrencia',
          entidade_id: created.id,
          detalhes: { numero_lote: created.numero_lote },
        });

        res.status(201).json({ guia: created });
      } catch (err) {
        console.error('[CREATE_OCORRENCIA_ERROR]', err);
        res.status(500).json({ error: 'Erro ao criar Guia de Ocorrência.' });
      }
    },
  );

  app.put(
    '/api/guias-ocorrencia/:id',
    requireAuth,
    requireRole(['SECRETARIO', 'DIRETOR', 'ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const user = req.authUser!;
        const { id } = req.params;
        const { numero_lote, mes_referencia, servidores, observacoes } = req.body || {};

        const supabase = getSupabaseAdmin();
        const { data: existing, error: getErr } = await supabase
          .from('guias_ocorrencia')
          .select('*')
          .eq('id', id)
          .maybeSingle();

        if (getErr && isMissingTableError(getErr)) {
          res.status(400).json({ error: SCHEMA_UPGRADE_MSG });
          return;
        }
        if (!existing) {
          res.status(404).json({ error: 'Guia de Ocorrência não encontrada.' });
          return;
        }
        if (user.perfil !== 'ADMIN_SRE' && existing.escola_id !== user.escola_id) {
          res.status(403).json({ error: 'Sem permissão para editar esta guia.' });
          return;
        }
        if (!['EM_PREENCHIMENTO', 'REPROVADA'].includes(existing.status)) {
          res.status(400).json({ error: 'Somente guias em preenchimento ou devolvidas podem ser editadas.' });
          return;
        }

        const { data: updated, error } = await supabase
          .from('guias_ocorrencia')
          .update({
            numero_lote: numero_lote || existing.numero_lote,
            mes_referencia: mes_referencia || existing.mes_referencia,
            servidores: Array.isArray(servidores) ? sortServidores(servidores) : existing.servidores,
            observacoes:
              observacoes !== undefined ? String(observacoes).trim() || null : existing.observacoes,
            updated_at: new Date().toISOString(),
          })
          .eq('id', id)
          .select('*')
          .single();

        if (error) {
          res.status(500).json({ error: 'Erro ao atualizar Guia de Ocorrência.' });
          return;
        }
        res.json({ guia: updated });
      } catch (err) {
        console.error('[UPDATE_OCORRENCIA_ERROR]', err);
        res.status(500).json({ error: 'Erro ao atualizar Guia de Ocorrência.' });
      }
    },
  );

  app.post('/api/guias-ocorrencia/:id/tramitar', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const { id } = req.params;
      const { acao, motivo_devolucao, parecer } = req.body || {};

      const supabase = getSupabaseAdmin();
      const { data: guia, error: getErr } = await supabase
        .from('guias_ocorrencia')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (getErr && isMissingTableError(getErr)) {
        res.status(400).json({ error: SCHEMA_UPGRADE_MSG });
        return;
      }
      if (!guia) {
        res.status(404).json({ error: 'Guia de Ocorrência não encontrada.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const updates: Record<string, unknown> = { updated_at: nowIso };

      if (acao === 'ENVIAR_DIRETOR') {
        if (!['SECRETARIO', 'DIRETOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Sem permissão.' });
          return;
        }
        if (user.perfil !== 'ADMIN_SRE' && guia.escola_id !== user.escola_id) {
          res.status(403).json({ error: 'Guia pertence a outra escola.' });
          return;
        }
        updates.status = 'AGUARDANDO_ASSINATURA';
        updates.motivo_devolucao = null;
        updates.signature_emissor = {
          nome: user.nome,
          email: user.email,
          masp: user.masp || 'Não informado',
          signed_at: nowIso,
          hash: createSignatureHash({ tipo: 'EMISSOR_OCORRENCIA', id, email: user.email, nowIso }),
        };
      } else if (acao === 'ASSINAR_DIRETOR') {
        if (!['DIRETOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Somente Diretor pode assinar.' });
          return;
        }
        if (user.perfil !== 'ADMIN_SRE' && guia.escola_id !== user.escola_id) {
          res.status(403).json({ error: 'Guia pertence a outra escola.' });
          return;
        }
        updates.status = 'AGUARDANDO_TAXACAO';
        updates.motivo_devolucao = null;
        updates.signature_diretor = {
          nome: user.nome,
          email: user.email,
          masp: user.masp || 'Não informado',
          signed_at: nowIso,
          hash: createSignatureHash({ tipo: 'DIRETOR_OCORRENCIA', id, email: user.email, nowIso }),
        };
      } else if (acao === 'DEVOLVER_EMISSOR') {
        if (!['DIRETOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Sem permissão.' });
          return;
        }
        if (!motivo_devolucao || !String(motivo_devolucao).trim()) {
          res.status(400).json({ error: 'Informe o motivo da devolução.' });
          return;
        }
        updates.status = 'EM_PREENCHIMENTO';
        updates.motivo_devolucao = String(motivo_devolucao).trim();
      } else if (acao === 'APROVAR_TAXADOR') {
        if (!['TAXADOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Somente Taxador SRE ou Admin pode homologar.' });
          return;
        }
        if (user.perfil === 'TAXADOR' && user.sre_id && guia.sre_id !== user.sre_id) {
          res.status(403).json({ error: 'Guia pertence a outra SRE.' });
          return;
        }
        updates.status = 'APROVADA';
        updates.motivo_devolucao = null;
        updates.homologacao_taxador = {
          nome: user.nome,
          email: user.email,
          masp: user.masp || 'Não informado',
          homologado_em: nowIso,
          parecer:
            typeof parecer === 'string' && parecer.trim()
              ? parecer.trim()
              : 'Homologada pela SRE',
          hash: createSignatureHash({ tipo: 'TAXADOR_OCORRENCIA', id, email: user.email, nowIso }),
        };
      } else if (acao === 'REPROVAR_TAXADOR') {
        if (!['TAXADOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Sem permissão.' });
          return;
        }
        if (!motivo_devolucao || !String(motivo_devolucao).trim()) {
          res.status(400).json({ error: 'Informe o motivo da devolução.' });
          return;
        }
        updates.status = 'REPROVADA';
        updates.motivo_devolucao = String(motivo_devolucao).trim();
      } else {
        res.status(400).json({ error: 'Ação inválida.' });
        return;
      }

      const { data: updated, error } = await supabase
        .from('guias_ocorrencia')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(500).json({ error: 'Erro ao tramitar Guia de Ocorrência.' });
        return;
      }

      await recordAuditLog({
        actor_email: user.email,
        actor_perfil: user.perfil,
        acao: `OCORRENCIA_${acao}`,
        entidade: 'guias_ocorrencia',
        entidade_id: id,
        detalhes: { novo_status: updates.status },
      });

      res.json({ guia: updated });
    } catch (err) {
      console.error('[TRAMITAR_OCORRENCIA_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao tramitar Guia de Ocorrência.' });
    }
  });

  app.delete('/api/guias-ocorrencia/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const supabase = getSupabaseAdmin();
      const { data: guia } = await supabase
        .from('guias_ocorrencia')
        .select('*')
        .eq('id', req.params.id)
        .maybeSingle();

      if (!guia) {
        res.status(404).json({ error: 'Guia não encontrada.' });
        return;
      }
      if (user.perfil !== 'ADMIN_SRE') {
        if (guia.escola_id !== user.escola_id) {
          res.status(403).json({ error: 'Sem permissão.' });
          return;
        }
        if (!['EM_PREENCHIMENTO', 'REPROVADA'].includes(guia.status)) {
          res.status(400).json({ error: 'Guia já tramitada não pode ser excluída.' });
          return;
        }
      }

      const { error } = await supabase.from('guias_ocorrencia').delete().eq('id', req.params.id);
      if (error) {
        res.status(500).json({ error: 'Erro ao excluir Guia de Ocorrência.' });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      console.error('[DELETE_OCORRENCIA_ERROR]', err);
      res.status(500).json({ error: 'Erro ao excluir Guia de Ocorrência.' });
    }
  });

  // Requerimentos vinculados às Guias de Ocorrência
  app.get('/api/guias-ocorrencia/:id/requerimentos', requireAuth, async (req, res) => {
    try {
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('requerimentos')
        .select('*')
        .eq('guia_ocorrencia_id', req.params.id)
        .order('created_at', { ascending: false });

      if (error) {
        if (isMissingTableError(error)) {
          res.json({ requerimentos: [] });
          return;
        }
        res.status(500).json({ error: 'Erro ao carregar requerimentos.' });
        return;
      }
      res.json({ requerimentos: data || [] });
    } catch (err) {
      console.error('[LIST_REQUERIMENTOS_ERROR]', err);
      res.status(500).json({ error: 'Erro ao carregar requerimentos.' });
    }
  });

  app.post(
    '/api/guias-ocorrencia/:id/requerimentos',
    requireAuth,
    requireRole(['SECRETARIO', 'DIRETOR', 'ADMIN_SRE']),
    wrapUpload(memoryUpload.single('pdf')),
    async (req: AuthRequest, res) => {
      try {
        const user = req.authUser!;
        const { id } = req.params;
        const supabase = getSupabaseAdmin();

        const { data: guia } = await supabase
          .from('guias_ocorrencia')
          .select('id, escola_id')
          .eq('id', id)
          .maybeSingle();

        if (!guia) {
          res.status(404).json({ error: 'Guia de Ocorrência não encontrada.' });
          return;
        }
        if (user.perfil !== 'ADMIN_SRE' && guia.escola_id !== user.escola_id) {
          res.status(403).json({ error: 'Sem permissão para anexar requerimento nesta guia.' });
          return;
        }

        let masp = String(req.body?.masp || '').trim();
        let nomeServidor = String(req.body?.nome_servidor || '').trim();
        let tipoOcorrencia = String(req.body?.tipo_ocorrencia || 'Requerimento Funcional').trim();
        let periodo = String(req.body?.periodo || '').trim();
        let origemTipo = 'MANUAL';
        let dados: Record<string, unknown> = {
          observacao: String(req.body?.observacao || '').trim(),
        };

        if (req.file) {
          origemTipo = 'PDF';
          const text = await extractTextFromPdfBuffer(req.file.buffer);
          const parsed = text ? extractPdfData(text) : null;
          const firstSrv = parsed?.servidores?.[0];
          if (firstSrv) {
            masp = masp || String(firstSrv.masp || '');
            nomeServidor = nomeServidor || String(firstSrv.nome || '');
            periodo =
              periodo ||
              [firstSrv.periodo_inicio, firstSrv.periodo_fim].filter(Boolean).join(' a ');
          }
          dados = {
            ...dados,
            arquivo: req.file.originalname,
            texto_extraido: text.slice(0, 4000),
          };
        }

        if (!nomeServidor) nomeServidor = 'Servidor não identificado';
        if (!masp) masp = '0000000-0';

        const { data: created, error } = await supabase
          .from('requerimentos')
          .insert({
            guia_ocorrencia_id: id,
            escola_id: guia.escola_id,
            masp,
            nome_servidor: nomeServidor,
            tipo_ocorrencia: tipoOcorrencia,
            periodo: periodo || null,
            origem_tipo: origemTipo,
            dados,
            created_by_email: user.email,
          })
          .select('*')
          .single();

        if (error) {
          if (isMissingTableError(error)) {
            res.status(400).json({ error: SCHEMA_UPGRADE_MSG });
            return;
          }
          res.status(500).json({ error: 'Erro ao salvar requerimento.' });
          return;
        }

        res.status(201).json({ requerimento: created });
      } catch (err) {
        console.error('[CREATE_REQUERIMENTO_ERROR]', err);
        res.status(500).json({ error: 'Erro ao salvar requerimento.' });
      }
    },
  );

  app.delete(
    '/api/requerimentos/:reqId',
    requireAuth,
    requireRole(['SECRETARIO', 'DIRETOR', 'ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const user = req.authUser!;
        const supabase = getSupabaseAdmin();
        const { data: existing } = await supabase
          .from('requerimentos')
          .select('*')
          .eq('id', req.params.reqId)
          .maybeSingle();

        if (!existing) {
          res.status(404).json({ error: 'Requerimento não encontrado.' });
          return;
        }
        if (user.perfil !== 'ADMIN_SRE' && existing.escola_id !== user.escola_id) {
          res.status(403).json({ error: 'Sem permissão.' });
          return;
        }

        await supabase.from('requerimentos').delete().eq('id', req.params.reqId);
        res.json({ deleted: true });
      } catch (err) {
        console.error('[DELETE_REQUERIMENTO_ERROR]', err);
        res.status(500).json({ error: 'Erro ao excluir requerimento.' });
      }
    },
  );

  // Edição e Tramitação em Lote de Guias de Faltas
  app.put(
    '/api/guias-faltas/:id',
    requireAuth,
    requireRole(['SECRETARIO', 'DIRETOR', 'ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const user = req.authUser!;
        const supabase = getSupabaseAdmin();
        const { data: existing } = await supabase
          .from('guias_faltas')
          .select('*')
          .eq('id', req.params.id)
          .maybeSingle();

        if (!existing) {
          res.status(404).json({ error: 'Registro não encontrado.' });
          return;
        }
        if (user.perfil !== 'ADMIN_SRE' && existing.escola_id !== user.escola_id) {
          res.status(403).json({ error: 'Sem permissão para editar.' });
          return;
        }
        if (!['EM_PREENCHIMENTO', 'REPROVADA'].includes(existing.status)) {
          res.status(400).json({ error: 'Registro já tramitado não pode ser editado.' });
          return;
        }

        const b = req.body || {};
        const { data: updated, error } = await supabase
          .from('guias_faltas')
          .update({
            mes_referencia: b.mes_referencia ?? existing.mes_referencia,
            masp: b.masp ?? existing.masp,
            nome_servidor: b.nome_servidor ?? existing.nome_servidor,
            cargo: b.cargo ?? existing.cargo,
            vinculo: b.vinculo ?? existing.vinculo,
            motivo: b.motivo ?? existing.motivo,
            periodo_inicio: b.periodo_inicio !== undefined ? b.periodo_inicio || null : existing.periodo_inicio,
            periodo_fim: b.periodo_fim !== undefined ? b.periodo_fim || null : existing.periodo_fim,
            dias: b.dias !== undefined ? Math.max(1, Number(b.dias) || 1) : existing.dias,
            informacoes: b.informacoes ?? existing.informacoes,
            updated_at: new Date().toISOString(),
          })
          .eq('id', req.params.id)
          .select('*')
          .single();

        if (error) {
          res.status(500).json({ error: 'Erro ao atualizar registro.' });
          return;
        }
        res.json({ guia: updated });
      } catch (err) {
        console.error('[UPDATE_FALTAS_ERROR]', err);
        res.status(500).json({ error: 'Erro ao atualizar registro.' });
      }
    },
  );

  // ============================================================================
  // CENTRAL DE MATRIZES CURRICULARES & FAIXAS PREVIDENCIÁRIAS
  // ============================================================================
  app.get('/api/matrizes/status', requireAuth, async (_req, res) => {
    try {
      await syncComponentesFromSupabase();
      const componentes = listarComponentesCurriculares();
      const status = await obterStatusMatrizes(componentes.length);
      res.json({ status });
    } catch (err) {
      console.error('[MATRIZES_STATUS_ERROR]', err);
      res.status(500).json({ error: 'Erro ao consultar matrizes globais.' });
    }
  });

  app.get('/api/matrizes/componentes', requireAuth, async (_req, res) => {
    await syncComponentesFromSupabase();
    res.json({ componentes: listarComponentesCurriculares() });
  });

  app.get('/api/matrizes/faixas', requireAuth, async (_req, res) => {
    const [inss, rpps] = await Promise.all([listarFaixasINSS(), listarFaixasRPPS()]);
    res.json({ inss, rpps });
  });

  const DEFAULT_TAXAS_GLOBAIS = {
    anoVigencia: 2026,
    salarioMinimo: 1621.0,
    aliquotaIpsemg: 3.2,
    tetoInss: 8475.55,
    cargos: {
      'PEBD 1A': { vencimentoIntegral: 2920.79, valorDiaAula: 27.04 },
      'PEBS 1A': { vencimentoIntegral: 2774.76, valorDiaAula: 25.69 },
      'EEB D1': { vencimentoIntegral: 2920.79, valorDiaAula: 97.35 },
      'ATB 1A': { vencimentoIntegral: 2017.95, valorDiaAula: 67.26 },
      'ASB 1A': { vencimentoIntegral: 1621.0, valorDiaAula: 54.04 },
      'AEB D1': { vencimentoIntegral: 3650.97, valorDiaAula: 121.6 },
    } as Record<string, { vencimentoIntegral: number; valorDiaAula: number }>,
  };

  app.get('/api/taxas-globais', requireAuth, async (_req, res) => {
    try {
      const supabase = getSupabaseAdmin();
      const [settingRes, inss, rpps] = await Promise.all([
        supabase
          .from('system_settings')
          .select('value, updated_by, updated_at')
          .eq('key', 'taxas_globais_json')
          .maybeSingle(),
        listarFaixasINSS(),
        listarFaixasRPPS(),
      ]);

      let merged = { ...DEFAULT_TAXAS_GLOBAIS, cargos: { ...DEFAULT_TAXAS_GLOBAIS.cargos } };
      if (!settingRes.error && settingRes.data?.value) {
        try {
          const parsed = JSON.parse(String(settingRes.data.value));
          if (parsed && typeof parsed === 'object') {
            merged = {
              anoVigencia:
                Number.isFinite(Number(parsed.anoVigencia)) && Number(parsed.anoVigencia) >= 2000
                  ? Math.round(Number(parsed.anoVigencia))
                  : DEFAULT_TAXAS_GLOBAIS.anoVigencia,
              salarioMinimo:
                Number.isFinite(Number(parsed.salarioMinimo)) && Number(parsed.salarioMinimo) >= 0
                  ? Number(parsed.salarioMinimo)
                  : DEFAULT_TAXAS_GLOBAIS.salarioMinimo,
              aliquotaIpsemg:
                Number.isFinite(Number(parsed.aliquotaIpsemg)) && Number(parsed.aliquotaIpsemg) >= 0
                  ? Number(parsed.aliquotaIpsemg)
                  : DEFAULT_TAXAS_GLOBAIS.aliquotaIpsemg,
              tetoInss:
                Number.isFinite(Number(parsed.tetoInss)) && Number(parsed.tetoInss) >= 0
                  ? Number(parsed.tetoInss)
                  : DEFAULT_TAXAS_GLOBAIS.tetoInss,
              cargos: {
                ...DEFAULT_TAXAS_GLOBAIS.cargos,
                ...(parsed.cargos && typeof parsed.cargos === 'object' ? parsed.cargos : {}),
              },
            };
          }
        } catch {
          // Usa defaults se JSON estiver corrompido
        }
      }

      res.json({
        taxas: {
          ...merged,
          atualizadoPor: settingRes.data?.updated_by || null,
          atualizadoEm: settingRes.data?.updated_at || null,
        },
        inss,
        rpps,
      });
    } catch (err) {
      console.error('[GET_TAXAS_GLOBAIS_ERROR]', err);
      res.status(500).json({ error: 'Erro ao carregar taxas globais.' });
    }
  });

  app.put(
    '/api/taxas-globais',
    requireAuth,
    requireRole(['ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const actor = req.authUser!;
        const body = req.body || {};
        const rawTaxas = body.taxas || {};

        const anoVigencia = Math.round(Number(rawTaxas.anoVigencia ?? 2026));
        const salarioMinimo = Number(rawTaxas.salarioMinimo);
        const aliquotaIpsemg = Number(rawTaxas.aliquotaIpsemg);
        const tetoInss = Number(rawTaxas.tetoInss);

        if (!Number.isFinite(anoVigencia) || anoVigencia < 2000 || anoVigencia > 2100) {
          res.status(400).json({ error: 'Ano de vigência inválido.' });
          return;
        }
        if (!Number.isFinite(salarioMinimo) || salarioMinimo < 0 || salarioMinimo > 1000000) {
          res.status(400).json({ error: 'Valor do salário mínimo base inválido.' });
          return;
        }
        if (!Number.isFinite(aliquotaIpsemg) || aliquotaIpsemg < 0 || aliquotaIpsemg > 50) {
          res.status(400).json({ error: 'Alíquota do IPSEMG deve estar entre 0% e 50%.' });
          return;
        }
        if (!Number.isFinite(tetoInss) || tetoInss < 0 || tetoInss > 1000000) {
          res.status(400).json({ error: 'Teto do INSS inválido.' });
          return;
        }

        const sanitizedCargos: Record<string, { vencimentoIntegral: number; valorDiaAula: number }> =
          {};
        const rawCargos =
          rawTaxas.cargos && typeof rawTaxas.cargos === 'object' ? rawTaxas.cargos : {};
        for (const [cargoKey, cargoVal] of Object.entries(rawCargos)) {
          const cleanKey = String(cargoKey || '').trim().toUpperCase().slice(0, 24);
          if (!cleanKey || !cargoVal || typeof cargoVal !== 'object') continue;
          const vInt = Number((cargoVal as Record<string, unknown>).vencimentoIntegral);
          const vDia = Number((cargoVal as Record<string, unknown>).valorDiaAula);
          if (!Number.isFinite(vInt) || vInt < 0 || !Number.isFinite(vDia) || vDia < 0) {
            res.status(400).json({ error: `Valores inválidos para o cargo ${cleanKey}.` });
            return;
          }
          sanitizedCargos[cleanKey] = {
            vencimentoIntegral: Number(vInt.toFixed(2)),
            valorDiaAula: Number(vDia.toFixed(2)),
          };
        }

        if (Object.keys(sanitizedCargos).length === 0) {
          res.status(400).json({ error: 'Informe ao menos um cargo com valores de referência.' });
          return;
        }

        const taxasToSave = {
          anoVigencia,
          salarioMinimo: Number(salarioMinimo.toFixed(2)),
          aliquotaIpsemg: Number(aliquotaIpsemg.toFixed(2)),
          tetoInss: Number(tetoInss.toFixed(2)),
          cargos: sanitizedCargos,
        };

        const nowIso = new Date().toISOString();
        const supabase = getSupabaseAdmin();
        const { error: upsertErr } = await supabase.from('system_settings').upsert(
          {
            key: 'taxas_globais_json',
            value: JSON.stringify(taxasToSave),
            updated_by: actor.email,
            updated_at: nowIso,
          },
          { onConflict: 'key' },
        );

        if (upsertErr) {
          console.error('[PUT_TAXAS_GLOBAIS_UPSERT_ERROR]', upsertErr);
          res.status(500).json({ error: 'Erro ao salvar taxas globais no Supabase.' });
          return;
        }

        const sanitizeFaixas = (list: unknown) => {
          if (!Array.isArray(list)) return [];
          return list
            .map((item, idx) => {
              const obj = (item || {}) as Record<string, unknown>;
              const valorMin = Number(obj.valor_min);
              const valorMax = Number(obj.valor_max);
              const aliquota = Number(obj.aliquota);
              const ded = Number(obj.parcela_deduzir);
              if (
                !Number.isFinite(valorMin) ||
                valorMin < 0 ||
                !Number.isFinite(valorMax) ||
                valorMax <= 0 ||
                !Number.isFinite(aliquota) ||
                aliquota < 0 ||
                aliquota > 100 ||
                !Number.isFinite(ded) ||
                ded < 0
              ) {
                return null;
              }
              return {
                faixa_ordem: Math.max(1, Math.round(Number(obj.faixa_ordem || idx + 1))),
                valor_min: Number(valorMin.toFixed(2)),
                valor_max: Number(valorMax.toFixed(2)),
                aliquota: Number(aliquota.toFixed(2)),
                parcela_deduzir: Number(ded.toFixed(2)),
                vigencia_ano: anoVigencia,
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);
        };

        const inssClean = sanitizeFaixas(body.inss);
        const rppsClean = sanitizeFaixas(body.rpps);

        if (inssClean.length > 0) {
          await atualizarFaixasINSS(inssClean, `edicao_manual_${anoVigencia}`, actor.email);
        }
        if (rppsClean.length > 0) {
          await atualizarFaixasRPPS(rppsClean, `edicao_manual_${anoVigencia}`, actor.email);
        }

        await recordAuditLog({
          actor_email: actor.email,
          actor_perfil: actor.perfil,
          acao: 'ATUALIZAR_TAXAS_GLOBAIS',
          entidade: 'system_settings',
          detalhes: {
            anoVigencia,
            salarioMinimo: taxasToSave.salarioMinimo,
            aliquotaIpsemg: taxasToSave.aliquotaIpsemg,
            tetoInss: taxasToSave.tetoInss,
            totalCargos: Object.keys(sanitizedCargos).length,
            totalFaixasInss: inssClean.length,
            totalFaixasRpps: rppsClean.length,
          },
        });

        const [savedInss, savedRpps] = await Promise.all([listarFaixasINSS(), listarFaixasRPPS()]);
        res.json({
          updated: true,
          taxas: {
            ...taxasToSave,
            atualizadoPor: actor.email,
            atualizadoEm: nowIso,
          },
          inss: savedInss,
          rpps: savedRpps,
        });
      } catch (err) {
        console.error('[PUT_TAXAS_GLOBAIS_ERROR]', err);
        res.status(500).json({ error: 'Erro interno ao salvar taxas globais.' });
      }
    },
  );

  app.post(
    '/api/matrizes/ingestao/:tipo',
    requireAuth,
    requireRole(['ADMIN_SRE']),
    wrapUpload(memoryUpload.array('files', 10)),
    async (req: AuthRequest, res) => {
      try {
        const tipo = String(req.params.tipo || '').toLowerCase();
        if (!['componentes', 'inss', 'rpps'].includes(tipo)) {
          res.status(400).json({ error: 'Tipo de matriz inválido (use componentes, inss ou rpps).' });
          return;
        }

        const actor = req.authUser!;
        const files = (req.files as Express.Multer.File[]) || [];
        const fileName = files[0]?.originalname || req.body?.nomeArquivo || `matriz_${tipo}.xlsx`;

        // Permite ingestão via planilhas XLSX/CSV OU JSON rows no body
        let rawRows: Record<string, unknown>[] = [];
        if (files.length > 0) {
          for (const f of files) {
            const wb = XLSX.read(f.buffer, { type: 'buffer' });
            for (const sheetName of wb.SheetNames) {
              const sheet = wb.Sheets[sheetName];
              const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
              rawRows.push(...json);
            }
          }
        } else if (Array.isArray(req.body?.rows)) {
          rawRows = req.body.rows;
        }

        if (rawRows.length === 0) {
          res.status(400).json({ error: 'Nenhum registro válido encontrado na planilha.' });
          return;
        }

        if (tipo === 'componentes') {
          const entries: [string, string][] = [];
          for (const r of rawRows) {
            const vals = Object.values(r).map((v) => String(v || '').trim()).filter(Boolean);
            const keys = Object.keys(r);
            const codKey = keys.find((k) => /cod|mat|comp/i.test(k));
            const descKey = keys.find((k) => /desc|nome|extenso|disc/i.test(k));
            const cod = codKey ? String(r[codKey] || '').trim() : vals[0] || '';
            const desc = descKey ? String(r[descKey] || '').trim() : vals[1] || '';
            if (cod && desc) entries.push([cod, desc]);
          }
          const result = await atualizarComponentesCurriculares(entries, fileName, actor.email);
          await recordAuditLog({
            actor_email: actor.email,
            actor_perfil: actor.perfil,
            acao: 'INGESTAO_COMPONENTES',
            entidade: 'componentes_curriculares',
            detalhes: { fileName, ...result },
          });
          res.json({ tipo, ...result });
          return;
        }

        const faixas = rawRows
          .map((r, idx) => {
            const keys = Object.keys(r);
            const getNum = (regex: RegExp, fallback: number) => {
              const k = keys.find((key) => regex.test(key));
              if (!k) return fallback;
              const num = Number(String(r[k]).replace(/[^\d.,-]/g, '').replace(',', '.'));
              return Number.isFinite(num) ? num : fallback;
            };
            return {
              faixa_ordem: Math.round(getNum(/ord|faixa/i, idx + 1)),
              valor_min: getNum(/min|ini/i, 0),
              valor_max: getNum(/max|fim|teto/i, 0),
              aliquota: getNum(/aliq|perc/i, 0),
              parcela_deduzir: getNum(/dedu|parc/i, 0),
              vigencia_ano: Math.round(getNum(/ano|vig/i, 2026)),
            };
          })
          .filter((f) => f.valor_max > 0 && f.aliquota > 0);

        if (faixas.length === 0) {
          res.status(400).json({
            error:
              'Não foi possível identificar as colunas (faixa_ordem, valor_min, valor_max, aliquota, parcela_deduzir).',
          });
          return;
        }

        const result =
          tipo === 'inss'
            ? await atualizarFaixasINSS(faixas, fileName, actor.email)
            : await atualizarFaixasRPPS(faixas, fileName, actor.email);

        await recordAuditLog({
          actor_email: actor.email,
          actor_perfil: actor.perfil,
          acao: `INGESTAO_${tipo.toUpperCase()}`,
          entidade: `calculadora_faixas_${tipo}`,
          detalhes: { fileName, ...result },
        });
        res.json({ tipo, ...result });
      } catch (err) {
        console.error('[MATRIZES_INGESTAO_ERROR]', err);
        res.status(500).json({ error: 'Erro ao processar planilha de matrizes.' });
      }
    },
  );

  app.post('/api/calculadora/previdencia', requireAuth, async (req, res) => {
    try {
      const salario = Number(req.body?.salarioBruto ?? req.body?.salario ?? 0);
      const regime = req.body?.regime === 'RPPS' ? 'RPPS' : 'INSS';
      const resultado = await calcularDescontoPrevidenciario(salario, regime);
      res.json(resultado);
    } catch (err) {
      console.error('[CALC_PREVIDENCIA_ERROR]', err);
      res.status(500).json({ error: 'Erro no cálculo previdenciário.' });
    }
  });

  // ============================================================================
  // COCKPIT REGIONAL SRE, RELATÓRIOS REGIONAIS & RETENÇÃO 90 DIAS
  // ============================================================================
  app.get(
    '/api/sre/metrics',
    requireAuth,
    requireRole(['TAXADOR', 'ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const user = req.authUser!;
        const supabase = getSupabaseAdmin();
        const sreFilter =
          user.perfil === 'TAXADOR' && user.sre_id
            ? user.sre_id
            : typeof req.query.sre_id === 'string' && req.query.sre_id
            ? req.query.sre_id
            : null;

        const qQi = supabase.from('guias_qi').select('id, status, escola_id, sre_id, mes_referencia, created_at');
        const qOc = supabase.from('guias_ocorrencia').select('id, status, escola_id, sre_id, mes_referencia, created_at');
        const qFa = supabase.from('guias_faltas').select('id, status, escola_id, sre_id, mes_referencia, created_at');
        const qEsc = supabase.from('escolas').select('id, nome, codigo_inep, municipio, sre_id');

        const [rQi, rOc, rFa, rEsc] = await Promise.all([
          sreFilter ? qQi.eq('sre_id', sreFilter) : qQi,
          sreFilter ? qOc.eq('sre_id', sreFilter) : qOc,
          sreFilter ? qFa.eq('sre_id', sreFilter) : qFa,
          sreFilter ? qEsc.eq('sre_id', sreFilter) : qEsc,
        ]);

        const guiasQi = rQi.data || [];
        const guiasOcorrencia = rOc.error ? [] : rOc.data || [];
        const guiasFaltas = rFa.data || [];
        const escolas = rEsc.data || [];

        const all = [
          ...guiasQi.map((g) => ({ ...g, fluxo: 'QI' })),
          ...guiasOcorrencia.map((g) => ({ ...g, fluxo: 'OCORRENCIA' })),
          ...guiasFaltas.map((g) => ({ ...g, fluxo: 'FALTAS' })),
        ];

        const byStatus = {
          EM_PREENCHIMENTO: all.filter((x) => x.status === 'EM_PREENCHIMENTO').length,
          AGUARDANDO_ASSINATURA: all.filter((x) => x.status === 'AGUARDANDO_ASSINATURA').length,
          AGUARDANDO_TAXACAO: all.filter((x) => x.status === 'AGUARDANDO_TAXACAO').length,
          APROVADA: all.filter((x) => x.status === 'APROVADA').length,
          REPROVADA: all.filter((x) => x.status === 'REPROVADA').length,
        };

        const escolaMap = new Map(escolas.map((e) => [e.id, e]));
        const perEscolaMap = new Map<
          string,
          { escola_id: string; escola_nome: string; municipio: string; pendentes: number; aprovadas: number; devolvidas: number; total: number }
        >();

        for (const item of all) {
          const esc = item.escola_id ? escolaMap.get(item.escola_id) : null;
          const key = item.escola_id || 'sem-escola';
          const current = perEscolaMap.get(key) || {
            escola_id: key,
            escola_nome: esc?.nome || 'Não vinculada',
            municipio: esc?.municipio || '—',
            pendentes: 0,
            aprovadas: 0,
            devolvidas: 0,
            total: 0,
          };
          current.total += 1;
          if (item.status === 'AGUARDANDO_TAXACAO') current.pendentes += 1;
          else if (item.status === 'APROVADA') current.aprovadas += 1;
          else if (item.status === 'REPROVADA') current.devolvidas += 1;
          perEscolaMap.set(key, current);
        }

        res.json({
          totais: {
            geral: all.length,
            qi: guiasQi.length,
            ocorrencia: guiasOcorrencia.length,
            faltas: guiasFaltas.length,
          },
          byStatus,
          porEscola: Array.from(perEscolaMap.values()).sort((a, b) => b.total - a.total),
        });
      } catch (err) {
        console.error('[SRE_METRICS_ERROR]', err);
        res.status(500).json({ error: 'Erro ao calcular métricas regionais.' });
      }
    },
  );

  app.get(
    '/api/retention/status',
    requireAuth,
    requireRole(['TAXADOR', 'ADMIN_SRE']),
    async (_req, res) => {
      try {
        const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
        const supabase = getSupabaseAdmin();

        const [rQi, rOc, rFa] = await Promise.all([
          supabase.from('guias_qi').select('id, created_at').lt('created_at', cutoff),
          supabase.from('guias_ocorrencia').select('id, created_at').lt('created_at', cutoff),
          supabase.from('guias_faltas').select('id, created_at').lt('created_at', cutoff),
        ]);

        res.json({
          cutoffDate: cutoff,
          retentionDays: 90,
          expiredCounts: {
            qi: rQi.data?.length || 0,
            ocorrencia: rOc.error ? 0 : rOc.data?.length || 0,
            faltas: rFa.data?.length || 0,
          },
        });
      } catch (err) {
        console.error('[RETENTION_STATUS_ERROR]', err);
        res.status(500).json({ error: 'Erro ao consultar retenção de 90 dias.' });
      }
    },
  );

  app.post(
    '/api/retention/cleanup',
    requireAuth,
    requireRole(['ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
        const supabase = getSupabaseAdmin();

        const [dQi, dOc, dFa] = await Promise.all([
          supabase.from('guias_qi').delete().lt('created_at', cutoff).select('id'),
          supabase.from('guias_ocorrencia').delete().lt('created_at', cutoff).select('id'),
          supabase.from('guias_faltas').delete().lt('created_at', cutoff).select('id'),
        ]);

        const removed = {
          qi: dQi.data?.length || 0,
          ocorrencia: dOc.error ? 0 : dOc.data?.length || 0,
          faltas: dFa.data?.length || 0,
        };

        await recordAuditLog({
          actor_email: req.authUser!.email,
          actor_perfil: req.authUser!.perfil,
          acao: 'LIMPEZA_RETENCAO_90D',
          entidade: 'retention',
          detalhes: removed,
        });

        res.json({ removed, cutoffDate: cutoff });
      } catch (err) {
        console.error('[RETENTION_CLEANUP_ERROR]', err);
        res.status(500).json({ error: 'Erro ao executar limpeza de retenção.' });
      }
    },
  );

  // ============================================================================
  // SUPORTE ESTADUAL / CHAMADOS E NOTIFICAÇÕES URGENTES
  // ============================================================================
  app.get('/api/suporte/chamados', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const supabase = getSupabaseAdmin();

      let query = supabase
        .from('suporte_chamados')
        .select('*')
        .order('created_at', { ascending: false });

      if (user.perfil === 'SECRETARIO' || user.perfil === 'DIRETOR') {
        if (user.escola_id) {
          query = query.or(`autor_email.eq.${user.email},escola_id.eq.${user.escola_id}`);
        } else {
          query = query.eq('autor_email', user.email);
        }
      } else if (user.perfil === 'TAXADOR' && user.sre_id) {
        query = query.or(`sre_id.eq.${user.sre_id},sre_id.is.null`);
      }

      const { data, error } = await query;
      if (error) {
        if (isMissingTableError(error)) {
          res.json({ chamados: [], schemaPending: true });
          return;
        }
        res.status(500).json({ error: 'Erro ao listar chamados de suporte.' });
        return;
      }

      res.json({ chamados: data || [], schemaPending: false });
    } catch (err) {
      console.error('[LIST_CHAMADOS_ERROR]', err);
      res.status(500).json({ error: 'Erro ao listar chamados.' });
    }
  });

  app.post('/api/suporte/chamados', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const { assunto, categoria, prioridade, mensagem } = req.body || {};

      if (typeof assunto !== 'string' || !assunto.trim() || typeof mensagem !== 'string' || !mensagem.trim()) {
        res.status(400).json({ error: 'Assunto e mensagem do chamado são obrigatórios.' });
        return;
      }

      const supabase = getSupabaseAdmin();
      let escolaNome: string | null = null;
      if (user.escola_id) {
        const { data: esc } = await supabase
          .from('escolas')
          .select('nome')
          .eq('id', user.escola_id)
          .maybeSingle();
        escolaNome = esc?.nome || null;
      }

      const protocolo = `SUP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(
        1000 + Math.random() * 9000,
      )}`;

      const { data: created, error } = await supabase
        .from('suporte_chamados')
        .insert({
          protocolo,
          autor_email: user.email,
          autor_nome: user.nome,
          autor_perfil: user.perfil,
          escola_id: user.escola_id,
          escola_nome: escolaNome,
          sre_id: user.sre_id,
          assunto: assunto.trim(),
          categoria: typeof categoria === 'string' ? categoria.trim() : 'DUVIDA_TAXACAO',
          prioridade: ['BAIXA', 'NORMAL', 'ALTA', 'URGENTE'].includes(prioridade) ? prioridade : 'NORMAL',
          mensagem: mensagem.trim(),
          status: 'ABERTO',
        })
        .select('*')
        .single();

      if (error) {
        if (isMissingTableError(error)) {
          res.status(400).json({ error: SCHEMA_UPGRADE_MSG });
          return;
        }
        res.status(500).json({ error: 'Erro ao abrir chamado de suporte.' });
        return;
      }

      // Cria notificação urgente se prioridade for ALTA/URGENTE
      if (created.prioridade === 'ALTA' || created.prioridade === 'URGENTE') {
        await supabase.from('notificacoes_urgentes').insert({
          sre_id: user.sre_id,
          titulo: `Chamado ${created.prioridade}: ${created.assunto}`,
          mensagem: `${user.nome} (${escolaNome || user.email}) abriu o protocolo ${protocolo}.`,
          tipo: 'SUPORTE',
          referencia_id: created.id,
        });
      }

      res.status(201).json({ chamado: created });
    } catch (err) {
      console.error('[CREATE_CHAMADO_ERROR]', err);
      res.status(500).json({ error: 'Erro ao registrar chamado.' });
    }
  });

  app.post(
    '/api/suporte/chamados/:id/responder',
    requireAuth,
    requireRole(['TAXADOR', 'ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const actor = req.authUser!;
        const { resposta, status } = req.body || {};
        if (typeof resposta !== 'string' || !resposta.trim()) {
          res.status(400).json({ error: 'Informe o texto da resposta.' });
          return;
        }

        const nextStatus = ['EM_ATENDIMENTO', 'RESOLVIDO', 'FECHADO'].includes(status)
          ? status
          : 'RESOLVIDO';
        const nowIso = new Date().toISOString();

        const supabase = getSupabaseAdmin();
        const { data: updated, error } = await supabase
          .from('suporte_chamados')
          .update({
            resposta: resposta.trim(),
            status: nextStatus,
            respondido_por: actor.nome,
            respondido_em: nowIso,
            updated_at: nowIso,
          })
          .eq('id', req.params.id)
          .select('*')
          .single();

        if (error || !updated) {
          res.status(404).json({ error: 'Chamado não encontrado.' });
          return;
        }

        res.json({ chamado: updated });
      } catch (err) {
        console.error('[RESPONDER_CHAMADO_ERROR]', err);
        res.status(500).json({ error: 'Erro ao responder chamado.' });
      }
    },
  );

  app.get('/api/notificacoes-urgentes', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      if (!['TAXADOR', 'ADMIN_SRE'].includes(user.perfil)) {
        res.json({ notificacoes: [] });
        return;
      }

      const supabase = getSupabaseAdmin();
      let query = supabase
        .from('notificacoes_urgentes')
        .select('*')
        .eq('dispensada', false)
        .order('created_at', { ascending: false })
        .limit(20);

      if (user.perfil === 'TAXADOR' && user.sre_id) {
        query = query.or(`sre_id.eq.${user.sre_id},sre_id.is.null`);
      }

      const { data, error } = await query;
      if (error) {
        res.json({ notificacoes: [] });
        return;
      }
      res.json({ notificacoes: data || [] });
    } catch {
      res.json({ notificacoes: [] });
    }
  });

  app.post('/api/notificacoes-urgentes/:id/marcar-lido', requireAuth, async (req, res) => {
    try {
      const supabase = getSupabaseAdmin();
      await supabase.from('notificacoes_urgentes').update({ lida: true }).eq('id', req.params.id);
      res.json({ ok: true });
    } catch {
      res.json({ ok: false });
    }
  });

  app.post('/api/notificacoes-urgentes/:id/dispensar', requireAuth, async (req, res) => {
    try {
      const supabase = getSupabaseAdmin();
      await supabase
        .from('notificacoes_urgentes')
        .update({ dispensada: true, lida: true })
        .eq('id', req.params.id);
      res.json({ ok: true });
    } catch {
      res.json({ ok: false });
    }
  });

  // ============================================================================
  // CONFERÊNCIA PÚBLICA DE AUTENTICIDADE (LEITURA SANITIZADA SEM DADOS SENSÍVEIS)
  // ============================================================================
  app.get('/api/public/conferencia/:tipo/:id', async (req, res) => {
    try {
      const { tipo, id } = req.params;
      const table =
        tipo === 'ocorrencia'
          ? 'guias_ocorrencia'
          : tipo === 'faltas'
          ? 'guias_faltas'
          : 'guias_qi';

      const supabase = getSupabaseAdmin();
      const { data: guia, error } = await supabase.from(table).select('*').eq('id', id).maybeSingle();
      if (error || !guia) {
        res.status(404).json({ error: 'Documento não localizado para conferência.' });
        return;
      }

      const [{ data: escola }, { data: sre }] = await Promise.all([
        guia.escola_id
          ? supabase
              .from('escolas')
              .select('nome, codigo_inep, municipio')
              .eq('id', guia.escola_id)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        guia.sre_id
          ? supabase.from('sres').select('nome').eq('id', guia.sre_id).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      const sanitizeStamp = (stamp: Record<string, unknown> | null) =>
        stamp
          ? {
              nome: stamp.nome,
              signed_at: stamp.signed_at || stamp.homologado_em,
              hash: stamp.hash,
              parecer: stamp.parecer,
            }
          : null;

      res.json({
        autenticidade: {
          id: guia.id,
          tipo,
          numero_lote: guia.numero_lote || `FALTAS-${String(guia.id).slice(0, 8)}`,
          mes_referencia: guia.mes_referencia,
          status: guia.status,
          escola_nome: escola?.nome || '—',
          escola_codigo: escola?.codigo_inep || '—',
          escola_municipio: escola?.municipio || '—',
          sre_nome: sre?.nome || '—',
          total_servidores: Array.isArray(guia.servidores) ? guia.servidores.length : 1,
          signature_emissor: sanitizeStamp(guia.signature_emissor),
          signature_diretor: sanitizeStamp(guia.signature_diretor),
          homologacao_taxador: sanitizeStamp(guia.homologacao_taxador),
          created_at: guia.created_at,
        },
      });
    } catch (err) {
      console.error('[CONFERENCIA_PUBLICA_ERROR]', err);
      res.status(500).json({ error: 'Erro ao consultar autenticidade do documento.' });
    }
  });

  // ============================================================================
  // PERSISTÊNCIA DOS CÓDIGOS DAS VERBAS (TAXADOR SRE / ADMIN_SRE)
  // ============================================================================
  const saveCodigosVerba = (tableName: 'guias_qi' | 'guias_ocorrencia'): RequestHandler => async (
    req: AuthRequest,
    res,
  ) => {
    try {
      const user = req.authUser!;
      const { id } = req.params;
      const updatesMap = req.body?.codigosPorServidor;

      if (!updatesMap || typeof updatesMap !== 'object' || Array.isArray(updatesMap)) {
        res.status(400).json({ error: 'Informe o mapa codigosPorServidor válido.' });
        return;
      }

      const supabase = getSupabaseAdmin();
      const { data: guia, error: getErr } = await supabase
        .from(tableName)
        .select('id, sre_id, servidores')
        .eq('id', id)
        .maybeSingle();

      if (getErr && isMissingTableError(getErr)) {
        res.status(400).json({ error: SCHEMA_UPGRADE_MSG });
        return;
      }
      if (!guia) {
        res.status(404).json({ error: 'Guia não encontrada.' });
        return;
      }
      if (user.perfil === 'TAXADOR' && user.sre_id && guia.sre_id !== user.sre_id) {
        res.status(403).json({ error: 'Guia pertence a outra SRE.' });
        return;
      }

      const sanitizeCode = (val: unknown): string | undefined => {
        if (typeof val !== 'string') return undefined;
        const clean = val.trim().slice(0, 40);
        return clean || undefined;
      };

      const rawList = Array.isArray(guia.servidores) ? guia.servidores : [];
      const nextServidores = rawList.map((srv: Record<string, unknown>, idx: number) => {
        const keyById = srv.id ? String(srv.id) : '';
        const keyByMasp = `${String(srv.masp || '').trim()}-${String(srv.adm || '01').trim()}`;
        const keyByIdx = `idx-${idx}`;
        const entry =
          (keyById && updatesMap[keyById]) || updatesMap[keyByMasp] || updatesMap[keyByIdx];
        if (!entry || typeof entry !== 'object') return srv;
        const obj = entry as Record<string, unknown>;
        const codigos = {
          ...(sanitizeCode(obj.contratoPrincipal)
            ? { contratoPrincipal: sanitizeCode(obj.contratoPrincipal) }
            : {}),
          ...(sanitizeCode(obj.aec) ? { aec: sanitizeCode(obj.aec) } : {}),
          ...(sanitizeCode(obj.segundaAdmissao)
            ? { segundaAdmissao: sanitizeCode(obj.segundaAdmissao) }
            : {}),
          ...(sanitizeCode(obj.inss) ? { inss: sanitizeCode(obj.inss) } : {}),
          ...(sanitizeCode(obj.ipsemg) ? { ipsemg: sanitizeCode(obj.ipsemg) } : {}),
          ...(sanitizeCode(obj.debitoSegundaAdmissao)
            ? { debitoSegundaAdmissao: sanitizeCode(obj.debitoSegundaAdmissao) }
            : {}),
        };
        return {
          ...srv,
          codigos_verba: Object.keys(codigos).length > 0 ? codigos : undefined,
        };
      });

      const { data: updated, error: updErr } = await supabase
        .from(tableName)
        .update({
          servidores: nextServidores,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select('id, servidores, updated_at')
        .single();

      if (updErr) {
        console.error('[SAVE_CODIGOS_VERBA_ERROR]', updErr);
        res.status(500).json({ error: 'Erro ao salvar códigos das verbas.' });
        return;
      }

      await recordAuditLog({
        actor_email: user.email,
        actor_perfil: user.perfil,
        acao: 'ATUALIZAR_CODIGOS_VERBA',
        entidade: tableName,
        entidade_id: id,
      });

      res.json({ updated: true, servidores: updated.servidores });
    } catch (err) {
      console.error('[SAVE_CODIGOS_VERBA_EXCEPTION]', err);
      res.status(500).json({ error: 'Erro interno ao salvar códigos das verbas.' });
    }
  };

  app.patch(
    '/api/guias-qi/:id/codigos-verba',
    requireAuth,
    requireRole(['TAXADOR', 'ADMIN_SRE']),
    saveCodigosVerba('guias_qi'),
  );
  app.patch(
    '/api/guias-ocorrencia/:id/codigos-verba',
    requireAuth,
    requireRole(['TAXADOR', 'ADMIN_SRE']),
    saveCodigosVerba('guias_ocorrencia'),
  );
}
