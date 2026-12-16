# G-Guia.IA — Gerenciador de Guias (Supabase + Google Auth + Vercel)

Portal institucional reconstruído para gestão, assinatura eletrônica e taxação de **Guias de QI (Quadro Informativo)** e **Guias de Faltas e Ocorrências**, com autenticação exclusiva via **Google (Supabase Auth)**, banco de dados PostgreSQL no **Supabase** e deploy pronto para **Vercel**.

## Arquitetura

- **Frontend**: React 19, Vite, TypeScript e Tailwind CSS v4.
- **Backend API**: Express (`server/app.ts`) executado localmente via `tsx server.ts` e na Vercel via Serverless Function (`api/index.ts` + `vercel.json`).
- **Banco de Dados e Login**: Supabase PostgreSQL (`@supabase/supabase-js`) + Google OAuth sem usuário/senha.
- **Controle de Acesso (RBAC)**: O administrador cadastra os e-mails Google autorizados e marca o perfil (`ADMIN_SRE`, `TAXADOR`, `DIRETOR`, `SECRETARIO`) diretamente no painel.

## Configuração Passo a Passo

### 1. Banco de Dados (Supabase)
1. Crie um projeto no [Supabase](https://supabase.com/dashboard).
2. Abra o **SQL Editor**, cole o conteúdo de `supabase/schema.sql` e execute.
3. Em **Authentication → Providers → Google**, habilite o provedor Google.
4. Em **Authentication → URL Configuration**, adicione em *Redirect URLs* a URL do seu app na Vercel e a URL de preview do AI Studio.

### 2. Variáveis de Ambiente (AI Studio e Vercel)
Configure as variáveis listadas em `.env.example`:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `ADMIN_EMAILS` (ex: `elienayhemerson@gmail.com`)

### 3. Desenvolvimento Local
```bash
npm install
npm run dev
```
