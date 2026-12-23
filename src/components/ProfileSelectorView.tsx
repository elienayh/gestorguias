import { useEffect, useState } from 'react';
import { ArrowRight, Building, LogOut, Shield } from 'lucide-react';
import type { AuthorizedUser, SreRecord } from '../types';

interface ProfileSelectorViewProps {
  currentUser: AuthorizedUser;
  sres: SreRecord[];
  initialSreId?: string;
  onSelect: (role: 'ADMIN_SRE' | 'TAXADOR', sreId: string, openSresProvisioning?: boolean) => void;
  onLogout: () => void;
}

export function ProfileSelectorView({
  currentUser,
  sres,
  initialSreId,
  onSelect,
  onLogout,
}: ProfileSelectorViewProps) {
  const [selectedSreId, setSelectedSreId] = useState<string>(initialSreId || sres[0]?.id || '');

  useEffect(() => {
    if (!selectedSreId && sres.length > 0 && !initialSreId) {
      setSelectedSreId(sres[0].id);
    }
  }, [sres, selectedSreId, initialSreId]);

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-6 font-sans">
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-3xl shadow-xl overflow-hidden animate-fadeIn">
        <div className="h-[4px] w-full bg-[#E30613]" />

        <div className="p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <div className="bg-[#18375B] text-white p-2.5 rounded-xl">
                <Shield className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-display font-black text-xl text-slate-900 uppercase tracking-tight">
                  Seleção de Contexto Regional
                </h1>
                <p className="text-xs font-mono text-slate-500">
                  {currentUser.nome} • {currentUser.email}
                </p>
              </div>
            </div>
            <span className="self-start sm:self-center text-[10px] font-mono font-bold uppercase tracking-wider bg-[#EBF3FA] text-[#18375B] border border-blue-200 px-2.5 py-1 rounded-full">
              Super Admin SRE
            </span>
          </div>

          {/* 1. Superintendência Regional (SRE) */}
          <div className="space-y-2">
            <label
              htmlFor="profile-sre-selector"
              className="text-[10px] font-mono font-black text-slate-500 uppercase tracking-widest block"
            >
              1. Superintendência Regional (SRE) de Destino
            </label>
            <select
              id="profile-sre-selector"
              value={selectedSreId}
              onChange={(e) => setSelectedSreId(e.target.value)}
              className="w-full text-xs font-mono font-bold p-3 border border-slate-300 bg-white text-slate-900 rounded-xl outline-none focus:border-[#18375B] shadow-2xs cursor-pointer"
            >
              <option value="">Todas as SREs (Visão Global)</option>
              {sres.map((sre) => (
                <option key={sre.id} value={sre.id}>
                  SRE {sre.nome} {sre.codigo ? `(${sre.codigo})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Banner Esteira de Provisionamento */}
          <div className="bg-gradient-to-r from-amber-50 to-orange-50 border-2 border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="p-1.5 bg-amber-200 text-amber-950 rounded-lg">
                  <Shield className="w-4 h-4" />
                </span>
                <h4 className="text-xs font-black uppercase text-amber-950 tracking-wider font-mono">
                  Esteira de Provisionamento: SRE & Responsável
                </h4>
              </div>
              <p className="text-[11px] text-amber-900 leading-relaxed">
                Precisa cadastrar uma nova Superintendência Regional ou vincular um administrador?
                Acesse diretamente a esteira de unidades e prazos.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelect('ADMIN_SRE', selectedSreId, true)}
              className="px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-[11px] uppercase tracking-wider rounded-xl shadow-sm border border-amber-700 transition-all cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              Criar SRE / Responsável
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 2. Perfil de Acesso Operacional */}
          <div>
            <label className="text-[10px] font-mono font-black text-slate-500 uppercase tracking-widest block mb-3">
              2. Perfil de Acesso Operacional
            </label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Administrador Regional SRE */}
              <button
                type="button"
                onClick={() => onSelect('ADMIN_SRE', selectedSreId, false)}
                className="text-left border border-slate-200 hover:border-[#18375B] bg-white hover:bg-[#EBF3FA]/40 p-6 flex flex-col justify-between min-h-[208px] transition-all cursor-pointer shadow-sm rounded-[24px] group"
              >
                <div className="space-y-3">
                  <div className="flex justify-between items-center gap-2">
                    <span className="p-2.5 bg-slate-100 group-hover:bg-[#EBF3FA] text-slate-800 group-hover:text-[#18375B] rounded-full transition-colors">
                      <Shield className="w-5 h-5" />
                    </span>
                    <span className="text-[8.5px] font-mono font-black border border-slate-200 bg-slate-50 text-slate-700 tracking-wider px-2 py-0.5 rounded-full">
                      GOVERNANÇA REGIONAL
                    </span>
                  </div>
                  <h3 className="font-display font-bold text-sm tracking-tight text-slate-900 uppercase group-hover:text-[#18375B] transition-colors">
                    Administrador Regional SRE
                  </h3>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Acesso total ao Cockpit de Gestão, Matrizes Globais, Prazos e Auditoria.
                    Gerencie escolas, taxadores, diretores e parâmetros regionais.
                  </p>
                </div>
                <div className="flex items-center pt-4 mt-4 border-t border-slate-100 w-full">
                  <span className="text-[10px] font-mono tracking-widest font-black text-slate-900 group-hover:text-[#18375B] flex items-center gap-1.5">
                    ENTRAR <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                  </span>
                </div>
              </button>

              {/* Taxador SRE */}
              <button
                type="button"
                onClick={() => onSelect('TAXADOR', selectedSreId, false)}
                className="text-left border border-slate-200 hover:border-amber-500 bg-white hover:bg-amber-50/40 p-6 flex flex-col justify-between min-h-[208px] transition-all cursor-pointer shadow-sm rounded-[24px] group"
              >
                <div className="space-y-3">
                  <div className="flex justify-between items-center gap-2">
                    <span className="p-2.5 bg-slate-100 group-hover:bg-amber-100 text-slate-800 group-hover:text-amber-700 rounded-full transition-colors">
                      <Building className="w-5 h-5" />
                    </span>
                    <span className="text-[8.5px] font-mono font-black border border-amber-200 bg-amber-50 text-amber-800 tracking-wider px-2 py-0.5 rounded-full">
                      HOMOLOGAÇÃO SRE
                    </span>
                  </div>
                  <h3 className="font-display font-bold text-sm tracking-tight text-slate-900 uppercase group-hover:text-amber-700 transition-colors">
                    Taxador SRE
                  </h3>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Acesso regional para auditar, calcular proventos, homologar ou devolver guias
                    de QI, Ocorrências e Faltas enviadas pelas escolas.
                  </p>
                </div>
                <div className="flex items-center pt-4 mt-4 border-t border-slate-100 w-full">
                  <span className="text-[10px] font-mono tracking-widest font-black text-slate-900 group-hover:text-amber-700 flex items-center gap-1.5">
                    ENTRAR <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                  </span>
                </div>
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pt-4 border-t border-slate-200">
            <p className="text-[10px] font-mono text-slate-500">
              Todas as ações executadas permanecem registradas na auditoria institucional.
            </p>
            <button
              type="button"
              onClick={onLogout}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] uppercase font-bold tracking-wider border border-slate-200 rounded-full transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" /> Sair da Conta
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
