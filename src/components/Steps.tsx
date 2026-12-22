// Passo a passo das conexões, para quem nunca abriu esses sites.
// Os nomes em negrito são os textos que aparecem nas telas de cada um (conferidos em dezembro de 2026).
type Kids = { children: React.ReactNode };

const Go = ({ href, children }: Kids & { href: string }) => <p className="ir"><a className="btn sm" href={href} target="_blank" rel="noreferrer">{children} ↗</a></p>;
const Ok = ({ children }: Kids) => <p className="okif"><b>Deu certo se</b> {children}</p>;
const Help = ({ q, children }: Kids & { q: string }) => <details className="ajuda"><summary>{q}</summary><div>{children}</div></details>;
// Desenho simplificado de uma tela, com o destaque no que é para clicar.
const Screen = ({ alt, title, children }: Kids & { alt: string; title: string }) => (
  <div className="tela" role="img" aria-label={alt}><div className="u" aria-hidden>{title}</div><div className="c" aria-hidden>{children}</div></div>
);

export const KeySteps = () => (
  <>
    <p className="tip">Faça no computador, com o celular do lado: o banco costuma pedir para você autorizar no app dele.</p>
    <details className="parte" name="pluggy" open>
      <summary><span>Parte 1</span>Conectar seu banco na Pluggy</summary>
      <ol className="steps">
        <li>Abra a página de verificação. Se pedir para entrar, clique em <b>Cadastrar-se</b> ou em <b>Continuar com Google</b>.
          <Go href="https://passport.pluggy.ai/verificar">Abrir a Pluggy</Go></li>
        <li>A página se chama <b>Verificar conta</b>. Em “Conectar um banco”, clique em <b>Conectar e adicionar à carteira</b>. Isso confirma o seu CPF e já conecta o banco.
          <Screen title="Verificar conta" alt="Desenho da página Verificar conta, com o botão Conectar e adicionar à carteira destacado">
            <b>Conectar um banco</b><span className="b x">Conectar e adicionar à carteira</span><span className="b">Conectar só a identidade</span>
          </Screen></li>
        <li>Escolha o seu banco e siga o que ele pedir. Comece por uma conta de pessoa física, no seu CPF.</li>
        <li>Autorize no app ou no site do banco, até o fim. A senha do banco é digitada só lá, nunca na Pluggy nem aqui.</li>
      </ol>
      <Ok>a Pluggy mostra <b>Conta verificada</b>. Agora abra a Parte 2, logo abaixo.</Ok>
      <Help q="Já conectei meu banco na Pluggy">Na mesma página, use <b>Verificar com esta conexão</b>. Se ela já mostra Conta verificada, vá direto para a Parte 2.</Help>
      <Help q="A conexão com o banco falhou">Quase sempre é a autorização que não terminou. Atualize o app do banco e tente de novo pelo celular.</Help>
    </details>
    <details className="parte" name="pluggy">
      <summary><span>Parte 2</span>Criar o acesso e copiar dois códigos</summary>
      <ol className="steps">
        <li>Abra a página <b>Acesso via API</b>, da Pluggy.
          <Go href="https://passport.pluggy.ai/acesso-api">Abrir Acesso via API</Go></li>
        <li>Escolha <b>Criar um time novo</b>. “Time” é só o nome que a Pluggy dá para a sua área. Ninguém mais entra nela.</li>
        <li>Em “Quais conexões estes apps podem ler?”, marque o seu banco. “Estes apps” é o seu Din Din.</li>
        <li>Clique em <b>Criar acesso</b>.
          <Screen title="Criar acesso via API" alt="Desenho da página Criar acesso via API: Criar um time novo escolhido, o banco marcado e o botão Criar acesso">
            <span className="i x">◉ Criar um time novo</span><span className="i">○ Usar um time existente</span>
            <small>Quais conexões estes apps podem ler?</small><span className="i x">☑ Seu banco</span><span className="b x">Criar acesso</span>
          </Screen></li>
        <li>Abre uma janela chamada <b>Suas credenciais</b>, com dois códigos. Copie cada um e cole nos campos abaixo. <b>Não feche essa janela ainda</b>: o Client secret só aparece uma vez.
          <Screen title="Suas credenciais" alt="Desenho da janela Suas credenciais, com o botão Copiar ao lado do Client ID e do Client secret">
            <small>Client ID</small><span className="i l">1a2b3c4d-…<span className="b x">Copiar</span></span>
            <small>Client secret</small><span className="i l">••••••••<span className="b x">Copiar</span></span>
          </Screen></li>
        <li>Clique em <b>Conferir e guardar</b>, aqui embaixo. Só depois feche a janela da Pluggy.</li>
      </ol>
      <Help q="Fechei a janela sem copiar">Na mesma página da Pluggy, clique em <b>Gerar novo secret</b> e em <b>Confirmar</b>. O Client ID continua o mesmo.</Help>
      <Help q="A Pluggy pede “Verifique sua conta primeiro”">Falta confirmar o CPF. Volte para a Parte 1.</Help>
      <Help q="A Pluggy pede verificação em duas etapas">É uma proteção dela. Saia da conta da Pluggy, entre de novo usando a verificação em duas etapas e repita.</Help>
    </details>
  </>
);

export const SecretSteps = () => (
  <ol className="steps">
    <li>Abra <b>Acesso via API</b>, na Pluggy.<Go href="https://passport.pluggy.ai/acesso-api">Abrir Acesso via API</Go></li>
    <li>Copie o <b>Client ID</b> que aparece na página e cole aqui.</li>
    <li>Clique em <b>Gerar novo secret</b> e em <b>Confirmar</b>. Copie o código novo e cole aqui antes de fechar a janela.</li>
  </ol>
);

export const ItemSteps = () => (
  <>
    <ol className="steps">
      <li>Volte para a página <b>Acesso via API</b>, da Pluggy.
        <Go href="https://passport.pluggy.ai/acesso-api">Abrir Acesso via API</Go></li>
      <li>Desça até <b>Conexões na API</b> e ache o seu banco. Se ele não estiver marcado, marque e clique em <b>Salvar</b>.</li>
      <li>Espere aparecer <b>Disponível na API</b>. Enquanto estiver “Sincronizando…”, aguarde alguns minutos e recarregue a página.</li>
      <li>Logo abaixo do nome do banco há um código comprido, o <b>itemId</b>. Copie.
        <Screen title="Conexões na API" alt="Desenho da lista Conexões na API: o banco com o aviso Disponível na API e, logo abaixo, o código itemId para copiar">
          <span className="l"><b>Seu banco</b><small>● Disponível na API</small></span><span className="i x">1a2b3c4d-5e6f-7a8b-9c0d-… ⧉</span>
        </Screen></li>
      <li>Cole abaixo, escreva o nome do banco e clique em <b>Conectar</b>.</li>
    </ol>
    <p className="tip">Pegue o código nessa página. O ID que aparece na <b>Carteira</b> é outro e não funciona aqui.</p>
    <Help q="Meu banco não aparece na lista">Primeiro conecte o banco na <a href="https://passport.pluggy.ai/connections" target="_blank" rel="noreferrer">Carteira da Pluggy</a>. Depois volte, marque ele em <b>Conexões na API</b> e clique em <b>Salvar</b>. Bancos novos não entram sozinhos.</Help>
    <Help q="Tenho mais de um banco">Conecte um de cada vez. Cada banco tem o próprio itemId.</Help>
  </>
);

export const AiSteps = () => (
  <>
    <ol className="steps">
      <li>Crie sua conta no Console da Claude. É separado do app Claude: a assinatura não vale aqui.
        <Go href="https://platform.claude.com">Abrir o Console</Go></li>
      <li>Coloque créditos, na parte de cobrança. É pago por uso, em dólar, com cartão. Comece com o menor valor.
        <Go href="https://platform.claude.com/settings/billing">Abrir a cobrança</Go></li>
      <li>Abra a página de chaves e clique em <b>Create key</b>. Se aparecerem outras formas de conectar, clique em <b>Somewhere else</b>.
        <Go href="https://platform.claude.com/keys/api-keys">Abrir as chaves</Go></li>
      <li>Dê o nome “Din Din”. Em <b>Expires</b>, escolha por quanto tempo a chave vale. Quando ela vencer, é só criar outra. Deixe o resto como está e confirme.</li>
      <li>Copie a chave, que começa com <b>sk-ant-</b>, e cole aqui. Ela só aparece uma vez.</li>
    </ol>
  </>
);

export const EmailSteps = () => (
  <ol className="steps">
    <li>Crie uma conta grátis no Resend, o serviço que envia o código. Use o seu e-mail pessoal e confirme pelo link que ele mandar.
      <Go href="https://resend.com/signup">Abrir o Resend</Go></li>
    <li>Abra a página de chaves e clique em <b>Create API Key</b>. Se ele oferecer um tutorial para enviar o primeiro e-mail, pode ignorar.
      <Go href="https://resend.com/api-keys">Abrir as chaves</Go></li>
    <li>Dê o nome “Din Din”. Em <b>Permission</b>, escolha <b>Sending access</b> e confirme.</li>
    <li>Copie a chave, que começa com <b>re_</b>. Ela só aparece uma vez.</li>
    <li>Escreva aqui o mesmo e-mail da conta do Resend e cole a chave.</li>
  </ol>
);

// Os campos já vão preenchidos pelo endereço; falta escolher o repositório, que o GitHub não deixa preencher.
const GITHUB_KEY = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({ name: "Din Din", description: "Atualizar o meu Din Din", expires_in: "none", contents: "write" })}`;
export const GithubSteps = ({ repo }: { repo: string }) => (
  <>
    <ol className="steps">
      <li>Abra a página de chaves do GitHub, com a mesma conta em que você copiou o Din Din. O nome e a permissão já vêm preenchidos.
        <Go href={GITHUB_KEY}>Criar a chave no GitHub</Go></li>
      <li>Em <b>Repository access</b>, escolha <b>Only select repositories</b> e marque <b>{repo}</b>. Assim a chave só alcança o seu Din Din.</li>
      <li>Vá até o fim da página e clique em <b>Generate token</b>. Se pedir confirmação, clique de novo.</li>
      <li>Copie o código, que começa com <b>github_pat_</b>, e cole aqui. Ele só aparece uma vez.</li>
    </ol>
    <Help q="O que essa chave pode fazer?">Mudar o código da sua cópia do Din Din, e só dela. Não alcança seus dados nem seus bancos. Fica guardada com criptografia, e você pode apagar no GitHub quando quiser.</Help>
  </>
);

export const ClaudeSteps = () => (
  <>
    <ol className="steps">
      <li>Abra os conectores do Claude, pelo computador. Clique em <b>+ Add</b> e em <b>Add custom connector</b>.
        <Go href="https://claude.ai/customize/connectors">Abrir os conectores</Go></li>
      <li>Cole o <b>Endereço</b> daqui e clique em <b>Continue</b>. Se pedir um nome, escreva “Din Din”.</li>
      <li>Em <b>Sign-in method</b>, escolha <b>API key</b>. Cole a <b>Chave</b> daqui e, em <b>Send as</b>, escolha <b>Authorization: Bearer</b>.</li>
      <li>Clique em <b>Add</b>.</li>
      <li>Abra uma conversa nova. No botão <b>+</b>, em <b>Connectors</b>, deixe o Din Din ligado e peça: “Organize os lançamentos pendentes do meu Din Din e me pergunte o que tiver dúvida”.</li>
    </ol>
    <Help q="Não acho essas opções">Os nomes podem aparecer em português, dependendo do idioma do seu Claude. Num plano Team ou Enterprise, só o dono da conta consegue adicionar. No plano grátis cabe um conector só.</Help>
  </>
);
