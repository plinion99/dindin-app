// Onde achar cada código no site da Pluggy.
const Out = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;

export const KeySteps = () => (
  <ol className="steps">
    <li>Abra a <Out href="https://passport.pluggy.ai/connections">Carteira da Pluggy</Out>, crie sua conta e conecte seu banco.</li>
    <li>Abra <Out href="https://passport.pluggy.ai/acesso-api">Acesso via API</Out>. Se pedir, confirme seu CPF e crie um time pessoal.</li>
    <li>Escolha os bancos que quer ver aqui e toque em <b>Criar acesso</b>.</li>
    <li>Copie o Client ID e o Client Secret para os campos abaixo. O Secret só aparece uma vez.</li>
  </ol>
);

export const ItemSteps = () => (
  <ol className="steps">
    <li>Ainda em <Out href="https://passport.pluggy.ai/acesso-api">Acesso via API</Out>, vá até <b>Conexões na API</b>.</li>
    <li>Espere o banco aparecer como <b>Disponível na API</b>.</li>
    <li>Copie o <b>itemId</b> que fica embaixo do nome do banco.</li>
  </ol>
);
