# PROJETO GANLEY | PWA (pt-PT)

Código estático, responsivo e instalável. Mantém as **10 regras**, os **22 hábitos**, os **378 dias**, os **domingos de descanso**, as estatísticas e o diário do ficheiro fornecido. Inclui gravação local, sincronização com um código secreto, importação e exportação. A página separada das abas usa login Google para guardar o HTML original e o seu progresso numa área Supabase privada por conta.

Como ainda não começaste a usar a aplicação, não precisas de migrar dados. As opções de importação e exportação continuam disponíveis para cópias futuras.

## 1. Preservação do original

O ficheiro original está em `original/PROJETO_GANLEY_REGRAS_DARK.html` e não foi modificado. Conserva também o original que já tens no teu computador. Trate esta pasta como uma **versão nova**: não substitui dados no navegador sem ação tua.

## 2. Configurar o Supabase

1. Cria um projeto em <https://supabase.com/dashboard>, ou abre o projeto existente.
2. Abre **SQL Editor → New query**, cola **todo o conteúdo de `schema.sql`** e executa. Cria as tabelas privadas e funções de sincronização. Se não tiveres permissão, pede ao proprietário/administrador da organização para executar o ficheiro.
3. A aplicação publicada já tem o **Project URL** e a **Publishable key** em `config.js`. Para usar outro projeto, substitui esses valores. Nunca uses uma chave `service_role` ou `secret` no frontend.
4. A PWA principal continua a usar o código secreto e não precisa de Email Auth.
5. Para usar **Continuar com Google** na página privada, cria um cliente OAuth do tipo Web na Google Cloud Console. Usa o URL de callback apresentado pelo Supabase como URI de redirecionamento autorizado.
6. Ativa Google em **Authentication → Sign In / Providers** no Supabase e introduz o Client ID/Secret ali. Em **Authentication → URL Configuration → Redirect URLs**, permite `https://brunored98.github.io/projeto-ganley-pwa/PROJETO_GANLEY_ABAS_SEPARADAS.html`. Guarda o Client Secret apenas no painel do Supabase — nunca no repositório nem no chat.
7. Depois de entrar com Google, escolhe o HTML original no ecrã privado; a página guarda-o e sincroniza o progresso na tabela `ganley_private_pages`, com RLS limitado à conta autenticada. O HTML e o progresso ficam no Supabase, não no Google Drive.

## 3. Testar no computador

Abre a linha de comandos na pasta onde está `index.html` e executa:

```sh
python -m http.server 8000
```

Vai a `http://localhost:8000`. **Não abras o HTML diretamente por `file://`**, porque o service worker e os módulos requerem servidor. Executa o SQL primeiro. No primeiro dispositivo, escolhe **Criar código novo** e guarda o código apresentado. Nos restantes, cola o mesmo código e escolhe **Usar código**. Com a Internet desligada, os dados ficam guardados no dispositivo e sincronizam quando a ligação regressar.

## 4. Importar o progresso anterior sem o perder

1. **Na versão original** do HTML e no navegador onde guardaste os dados, carrega em **Exportar progresso**. Conserva o ficheiro `progresso-projeto-ganley.json` como cópia.
2. Na nova PWA, cria um código ou liga um código existente.
3. Carrega em **Importar JSON** e escolhe esse ficheiro. Confirma a substituição dos campos correspondentes, depois **Sincronizar agora**.
4. Se a versão antiga e a PWA partilharem exatamente a **mesma origem** (protocolo, domínio e porta), também podes usar **Importar progresso antigo deste navegador**: procura a chave original `ganley2028_dark_v3`. Um HTML aberto por `file://` não partilha necessariamente armazenamento com um site HTTPS, mesmo no mesmo dispositivo. Por isso, a via do JSON é a mais segura.
5. No telemóvel, abre a versão publicada e usa **o mesmo código**. Confirma duas ou três tarefas e o diário antes de apagares cópias antigas.

Nota: a importação apenas traz os dias, tarefas e nota da versão antiga. **Não apaga a chave original**. Se já houver dados sincronizados, os campos importados serão atualizados; faz antes uma exportação. Os dados sem código ficam num perfil local separado.

## 5. Publicar a PWA

Publica os ficheiros da aplicação (`index.html`, `app.js`, `config.js`, `habits.js`, `manifest.webmanifest`, `styles.css`, `sw.js`, `PROJETO_GANLEY_ABAS_SEPARADAS.html`, `private-page.js`, `manifest-abas.webmanifest` e as pastas `icons/` e `vendor/`), sem colocar `index.html` dentro de uma subpasta adicional. O HTML original é carregado pelo utilizador para a área privada depois de iniciar sessão; não o coloques no repositório público. A pasta `original/` não é necessária para o site; podes mantê-la apenas no teu computador. Algumas opções:

- **Netlify:** no painel, cria um site com a opção de publicar uma pasta por arrastar e largar. Prepara uma cópia de publicação apenas com os ficheiros e pastas indicados acima e arrasta-a (diretório raiz correto).
- **GitHub Pages:** coloca os ficheiros num repositório GitHub, ativa Pages com deployment da branch e usa o URL indicado (`https://utilizador.github.io/repositorio/`).
- **Qualquer servidor estático HTTPS** também serve, desde que publique `manifest.webmanifest`, JavaScript, `sw.js` e os ícones.

O código de sincronização não usa redirects de autenticação. Para atualizações, publica os novos ficheiros e **aumenta a versão `CACHE` em `sw.js`** para atualizar a cache dos dispositivos instalados.

## 6. Instalar

- **PC, Chrome/Edge:** abre o site HTTPS e escolhe **Instalar** no menu/barra de endereço.
- **Android, Chrome:** abre o site e usa **Instalar aplicação** ou menu ⋮ → **Adicionar ao ecrã principal / Instalar**.
- **iPhone, Safari:** abre o site, toca no botão **Partilhar** → **Adicionar ao ecrã principal**. A instalação depende da versão de iOS e navegador.

Não existe APK ou IPA separado: a mesma PWA funciona como site e como aplicação instalada.

## 7. Funcionamento e limitações importantes

- Os dados offline usam `localStorage` isolado por código no dispositivo; o service worker guarda a interface. **Exporta cópias periodicamente:** limpar dados do browser, desinstalar a PWA ou modo privado pode apagar o armazenamento local.
- O código é uma chave secreta aleatória de 256 bits. O servidor guarda apenas o seu hash; **quem tiver o código pode ler, alterar e apagar o progresso**. Guarda-o num local seguro. Se o perderes, não há recuperação por email. O botão **Revogar código** invalida-o e apaga os dados online, mantendo uma cópia local.
- A sincronização usa `public.ganley_sync_records`, com **uma linha por tarefa** e uma linha para o diário. Alterações a tarefas diferentes são combinadas. Se a mesma tarefa for alterada em dois dispositivos, ganha a alteração com timestamp maior. Para o diário, prevalece o texto mais recente (não junta parágrafos); exporta antes de editar em simultâneo.
- Falhas de rede não bloqueiam a edição. Os dados continuam no dispositivo e sincronizam quando a ligação regressa; também podes usar **Sincronizar agora**.
- A interface mostra 12 dias por página para não carregar de uma vez milhares de caixas de seleção.
- O botão **Repor dados deste perfil** apaga os dados locais e, se estiveres ligado por código, também os registos online. O botão **Revogar código** apaga a conta de sincronização e invalida o código.
- A chave **Publishable** é pública por definição; **NUNCA** incluas a `service_role` ou chaves `secret` no site. As tabelas não permitem acesso direto; as funções validam o código e aceitam apenas lotes de dados válidos.
- O URL e a Publishable key já estão configurados. A sincronização só funciona depois de executar `schema.sql` no projeto Supabase; confirma-a em dois dispositivos antes de dependeres dela.
- A página privada pede autenticação Google e guarda o HTML original e os dados do utilizador em `ganley_private_pages`. A política RLS limita a leitura e escrita ao `user_id` da sessão autenticada. A página e o manifest públicos não contêm o HTML original.

## Referências

- [Supabase: funções da base de dados](https://supabase.com/docs/guides/database/functions)
- [Supabase: Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [PostgreSQL: extensão pgcrypto](https://www.postgresql.org/docs/current/pgcrypto.html)
- [web.dev: instalação PWA](https://web.dev/learn/pwa/installation/)
