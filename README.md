# Din Din

App de finanças pessoais para uma pessoa só. Cada pessoa tem a própria cópia, com o próprio banco de dados e a própria senha.

- **Rodar no computador:** copie `.env.example` para `.env.local`, preencha `APP_PASSWORD` e `SESSION_SECRET`, e use `npm run dev`. Sem `DATABASE_URL`, os dados ficam em `.data/`.
- **Publicar na Vercel:** são necessárias as variáveis do `.env.example`. A cada publicação, o banco é atualizado antes de a versão nova entrar no ar.
- **Senha:** a primeira vem de `APP_PASSWORD`. Ao trocar dentro do app, a nova fica no banco, com scrypt. Trocar `APP_PASSWORD` na Vercel volta a valer por cima. A recuperação por e-mail usa a conta do Resend de cada pessoa.
- **Bancos e IA:** as chaves são coladas dentro do app e ficam criptografadas com o `SESSION_SECRET`. Se ele mudar, é preciso colar de novo.
- **Lançar uma versão:** acrescente a versão no topo de `novidades.json`. As cópias comparam com o arquivo do repositório público e avisam.
- **Mudar o banco:** `src/db/schema.sql` roda inteiro a cada mudança, também em bancos com dados. Só acrescente, sempre com `if not exists`, e nunca apague coluna ou tabela.
- **Guia de instalação:** `docs/index.html`, uma página só, para quem nunca programou. O nome do repositório público aparece nela e em `src/lib/version.ts`: os dois precisam ser iguais.
