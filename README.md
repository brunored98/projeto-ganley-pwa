# PROJETO GANLEY | PWA (pt-PT)

Código estático, responsivo e instalável. Mantém as **10 regras**, os **22 hábitos**, os **378 dias**, os **domingos de descanso**, as estatísticas e o diário do ficheiro fornecido. Inclui autenticação por ligação enviada por email, gravação local, sincronização por registo e importação dos dados antigos.

Como ainda não começaste a usar a aplicação, não precisas de migrar dados. As opções de importação e exportação continuam disponíveis para cópias futuras.

## 1. Preservação do original

O ficheiro original está em `original/PROJETO_GANLEY_REGRAS_DARK.html` e não foi modificado. Conserva também o original que já tens no teu computador. Trate esta pasta como uma **versão nova**: não substitui dados no navegador sem ação tua.

## 2. Configurar o Supabase

1. Cria um projeto em <https://supabase.com/dashboard>.
2. Abre **SQL Editor**, cola **todo o conteúdo de `schema.sql`** e executa. Cria tabela com RLS, funções de sincronização e reposição. A tabela é privada por utilizador. Não uses chave de serviço no browser.
3. Na área de chaves/API do projeto, copia o **Project URL** e a **Publishable key** (`sb_publishable_...`; também serve a `anon` legada, no formato JWT). Abre `config.js` e preenche as duas strings vazias. Enquanto estiverem vazias, a aplicação fica em modo offline e não tenta contactar um projeto fictício.
4. Em **Authentication → Providers → Email**, mantém acesso por email ativo. A app envia uma *magic link*, não pede palavra-passe.
5. Em **Authentication → URL Configuration**, define **Site URL** como o endereço completo onde publicarás o site (ex.: `https://teu-site.netlify.app/`). Adiciona também **Redirect URLs** adequados para cada endereço que usarás; para teste local acrescenta `http://localhost:8000/**`. O link de acesso tem de voltar à origem correta.
6. Se fores usar magia links para utilizadores fora dos emails autorizados no painel, configura um fornecedor SMTP próprio em **Authentication → SMTP Settings**. O serviço de email por defeito tem restrições e limites.

## 3. Testar no computador

Abre a linha de comandos na pasta onde está `index.html` e executa:

```sh
python -m http.server 8000
```

Vai a `http://localhost:8000`. **Não abras o HTML diretamente por `file://`**, porque o service worker e os módulos requerem servidor. Marca hábitos; fecha e volta a abrir para testar persistência. Com a Internet ligada, pede um link de email, abre no mesmo navegador, usa **Sincronizar agora** e verifica o estado. Com a Internet desligada os dados e a interface continuam disponíveis **após a primeira visita online**. Quando recuperares a ligação, sincronizam.

## 4. Importar o progresso anterior sem o perder

1. **Na versão original** do HTML e no navegador onde guardaste os dados, carrega em **Exportar progresso**. Conserva o ficheiro `progresso-projeto-ganley.json` como cópia.
2. Na nova PWA, entra na conta Supabase (se quiseres que os dados sejam enviados para outros dispositivos).
3. Carrega em **Importar JSON** e escolhe esse ficheiro. Confirma a substituição dos campos correspondentes, depois **Sincronizar agora**.
4. Se a versão antiga e a PWA partilharem exatamente a **mesma origem** (protocolo, domínio e porta), também podes usar **Importar progresso antigo deste navegador**: procura a chave original `ganley2028_dark_v3`. Um HTML aberto por `file://` não partilha necessariamente armazenamento com um site HTTPS, mesmo no mesmo dispositivo. Por isso, a via do JSON é a mais segura.
5. No telemóvel, abre a versão publicada, inicia sessão **com o mesmo email** e sincroniza. Confirma duas ou três tarefas e o diário antes de apagares cópias antigas.

Nota: a importação apenas traz os dias, tarefas e nota da versão antiga. **Não apaga a chave original**. Se já houver dados na conta, os campos importados serão atualizados; faz antes uma exportação. Os dados sem sessão ficam num perfil separado dos dados de cada conta.

## 5. Publicar a PWA

Publica os ficheiros da aplicação (`index.html`, `app.js`, `config.js`, `habits.js`, `manifest.webmanifest`, `styles.css`, `sw.js` e as pastas `icons/` e `vendor/`), sem colocar `index.html` dentro de uma subpasta adicional. A pasta `original/` não é necessária para o site; podes mantê-la apenas no teu computador. Algumas opções:

- **Netlify:** no painel, cria um site com a opção de publicar uma pasta por arrastar e largar. Prepara uma cópia de publicação apenas com os ficheiros e pastas indicados acima e arrasta-a (diretório raiz correto).
- **GitHub Pages:** coloca os ficheiros num repositório GitHub, ativa Pages com deployment da branch e usa o URL indicado (`https://utilizador.github.io/repositorio/`).
- **Qualquer servidor estático HTTPS** também serve, desde que publique `manifest.webmanifest`, JavaScript, `sw.js` e os ícones.

Depois da publicação, atualiza a **Site URL** e os redirects no Supabase, incluindo o URL HTTPS efetivo. Para atualizações, sobe de novo os ficheiros e **aumenta a versão `CACHE` em `sw.js`** para atualizar a cache dos dispositivos instalados.

## 6. Instalar

- **PC, Chrome/Edge:** abre o site HTTPS e escolhe **Instalar** no menu/barra de endereço.
- **Android, Chrome:** abre o site e usa **Instalar aplicação** ou menu ⋮ → **Adicionar ao ecrã principal / Instalar**.
- **iPhone, Safari:** abre o site, toca no botão **Partilhar** → **Adicionar ao ecrã principal**. A instalação depende da versão de iOS e navegador.

Não existe APK ou IPA separado: a mesma PWA funciona como site e como aplicação instalada.

## 7. Funcionamento e limitações importantes

- Os dados offline usam `localStorage` isolado por conta no dispositivo; o service worker guarda a interface (HTML, CSS, JS e ícones). **Exporta cópias periodicamente:** limpar dados do browser, desinstalar a PWA ou modo privado pode apagar o armazenamento local.
- A sincronização usa `public.ganley_records`, com **uma linha por tarefa** e uma linha para o diário. As alterações a tarefas diferentes são combinadas. Se a mesma tarefa for alterada em dois dispositivos, a alteração com timestamp maior ganha. **Mantém os relógios certos** nos dispositivos. Para o diário, prevalece o texto com timestamp maior (não junta parágrafos); exporta antes de editar em simultâneo em dois dispositivos.
- Falhas de rede não bloqueiam a edição. Os dados continuam no dispositivo e é possível repetir **Sincronizar agora**. Se início de sessão expirar offline, podem ser necessárias novas credenciais quando voltar a haver Internet.
- Sincronização não é em tempo real: verifica no login, em mudanças locais e quando a ligação regressa; no segundo dispositivo usa **Sincronizar agora**.
- A interface mostra 12 dias por página para não carregar de uma vez milhares de caixas de seleção.
- O botão **Repor dados deste perfil** apaga o perfil atual. Numa conta Supabase, necessita de Internet e elimina também os registos no servidor; no perfil sem conta, apaga só os dados locais sem conta.
- A chave **Publishable** é pública por definição; **NUNCA** incluas a `service_role` ou chaves `secret` no site. Na Base de Dados, RLS e permissões de função protegem os dados de outros utilizadores.
- Não consegui testar o registo ou sincronização contra **o teu** Supabase, porque faltam o URL, a chave e o projeto remoto. Faz um teste fim a fim em dois navegadores/dispositivos antes de dependeres da sincronização.

## Referências

- [Supabase: início de sessão sem palavra-passe](https://supabase.com/docs/guides/auth/auth-email-passwordless)
- [Supabase: Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase: configuração SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
- [web.dev: instalação PWA](https://web.dev/learn/pwa/installation/)
