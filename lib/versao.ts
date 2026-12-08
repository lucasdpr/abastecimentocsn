/** Identifica a versão publicada (commit na Vercel). Muda a cada deploy com código novo; 'dev' fora da Vercel. */
export const VERSAO_APP = process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || 'dev'
