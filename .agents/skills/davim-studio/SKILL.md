---
name: davim-studio
description: Regras de design system, arquitetura e padrões de código do site Davim Studio
---

# Davim Studio — Diretrizes de Projeto

Consulte e aplique estas regras em qualquer tarefa de criação, refatoração, estilização, escrita de copy ou adição de funcionalidades neste repositório.

---

## 1. Identidade Visual (CMYK + Tech)

### Layout e Superfícies
- Manter a estrutura de dashboard com **sidebar escura** (`#0F172A`) e **área principal clara** (`#F1F5F9` no fundo geral e `#FFFFFF` nos cards e área de conteúdo).
- Preservar a separação visual limpa entre navegação/marca (sidebar escura) e conteúdo técnico (superfícies claras com bordas sutis e elevação discreta).

### Paleta e Tokens CSS (`:root`)
Usar obrigatoriamente CSS Custom Properties em `css/style.css` e evitar cores hexadecimais hardcoded fora de `:root`:

- **Tokens de Identidade (CMYK + Tech):**
  - `--cmyk-cyan: #00B4D8` — destaque principal, estado ativo de abas/seletores, foco e interações.
  - `--cmyk-magenta: #E11D48` — acentos secundários, destaque em hover de cards e indicadores ativos.
  - `--cmyk-yellow: #F59E0B` — detalhes laterais de cards, ícones e caixas de aviso/instrução.
  - `--cmyk-key: #0F172A` — preto técnico para sidebar, títulos principais e botões de alto contraste.
- **Tokens Funcionais e de Superfície:**
  - `--bg-body: #F1F5F9`
  - `--bg-sidebar: #0F172A`
  - `--bg-card: #FFFFFF`
  - `--text-sidebar: #E2E8F0`
  - `--text-main: #1E293B`
  - `--text-light: #64748B`
- **Consistência cromática:**
  - Sombras e brilhos de destaque devem derivar de `--cmyk-cyan` (`rgba(0, 180, 216, ...)`), nunca de tons divergentes.
  - Não declarar variáveis CSS sem uso.

### Tipografia
- Usar **apenas `Inter` e `Poppins`** (Google Fonts):
  - **`Poppins`**: títulos (`h1`, `h2`, `h3`), botões de navegação e CTAs. Importar todos os pesos realmente utilizados no CSS (ex.: `500;600;700`).
  - **`Inter`**: corpo de texto, descrições, listas, FAQs e controles de interface (`300;400;600`).
- **Proibido** importar ou usar `Saira Condensed` ou fontes decorativas extras.

---

## 2. Regras de Código e Arquitetura

### HTML e CSS
- **Proibido estilos inline (`style="..."`) no HTML:** toda regra visual deve viver em folhas CSS externas (`css/style.css` ou módulos CSS), aplicada via classes semânticas e tokens.
- **Sem CSS morto:** toda animação referenciada em `animation:` precisa ter o `@keyframes` correspondente declarado; remover seletores e variáveis sem uso.
- **HTML semântico e acessível:**
  - Manter hierarquia correta de títulos (começando em `<h1>`).
  - Em abas, utilizar atributos ARIA adequados (`role="tablist"`, `role="tab"`, `aria-selected`, `aria-controls`, `role="tabpanel"`).
  - Em botões compostos apenas por ícone, fornecer `aria-label` e `type="button"`.
  - Em inputs customizados (como radio buttons estilizados), evitar `display: none` para preservar foco e navegação por teclado (preferir ocultação acessível estilo `sr-only`).
  - Links com `target="_blank"` devem incluir `rel="noopener noreferrer"` e URL válida (nunca deixar `href="#"`).

### JavaScript e Separação de Responsabilidades
- **Proibido handlers inline no HTML** (`onclick=`, `onchange=`, `onerror=`, etc.): registrar todas as interações em JavaScript com `addEventListener`, usando `data-*` quando precisar associar elementos a ações ou alvos.
- Evitar poluir o escopo global (`window`) com funções de UI.
- Tratar estados assíncronos e interações repetidas de forma segura (por exemplo, evitar sobrescrever o texto original de um botão em cliques rápidos sucessivos).

### Fonte Única de Verdade (Sem Dados Duplicados)
- **Proibido duplicar dados entre HTML, CSS e JS:**
  - Templates de mensagem/orçamento devem existir em um único local (estrutura JS ou arquivo JSON) e popular o `<textarea>` dinamicamente na inicialização, sem duplicar o texto padrão no HTML.
  - Textos de rodapé/copyright devem existir apenas no HTML — nunca duplicados via `content:` em pseudo-elementos CSS (`::after` / `::before`).
  - Contagens e coleções (como quantidade de slides do carrossel) devem ser lidas dinamicamente do DOM ou da fonte de dados, nunca fixadas em constantes mágicas.
- Ao trocar templates no gerador de mensagem, evitar sobrescrever silenciosamente edições feitas pelo usuário sem salvaguarda.

### Dependências e Performance
- Scripts externos de CDN não devem bloquear a renderização no `<head>` e, sempre que possível, devem usar versão fixa (pinada).
- Imagens devem ter dimensões adequadas ao tamanho renderizado, texto alternativo (`alt`) descritivo e `loading="lazy"` quando estiverem fora da dobra inicial.

---

## 3. Regras de Negócio (Escopo do Davim Studio)

### O que o estúdio oferece
- **Modelagem 3D Mecânica e Técnica (CAD):** peças sólidas, montagens paramétricas, chaparia e soldagem (foco em SolidWorks) com precisão dimensional e funcionalidade mecânica.
- **Desenho Técnico:** folhas de desenho para chão de fábrica com vistas, cortes, cotas e tolerâncias.
- **Preparação para Manufatura:** otimização de geometrias para **Usinagem CNC**, **Impressão 3D técnica/funcional** (FDM/Resina) e **Corte a Laser**.
- **Renderização de Produto:** imagens realistas e animações lineares simples para validação estética, manuais técnicos ou divulgação.
- **Entregáveis padrão:** arquivos técnicos/intercâmbio como `Parasolid`, `STEP`, `IGES`, `STL`, `OBJ`, `DXF`, `DWG` e `PDF`.

### Restrições Obrigatórias (Copy, Templates, FAQ e Portfólio)
- **NUNCA sugerir ou exemplificar modelagem orgânica ou personagens** em textos, cards, portfólio ou templates de orçamento (ex.: **jamais** mencionar *"Action Figure"*, esculturas, rostos, criaturas ou personagens — mesmo no template de Impressão 3D).
- **NUNCA oferecer** simulações físicas avançadas (FEA/CFD) ou animações complexas.
- **Solução exclusivamente digital:** deixar claro que o estúdio **não fabrica peças físicas**, entregando apenas os arquivos de engenharia/projeto.
- **Arquivos nativos (`SLDPRT`, `BLEND`):** explicitar que não estão inclusos no pacote padrão, sendo negociados apenas à parte.
- **Exemplos alinhados ao negócio:** usar exemplos técnicos reais como engrenagens, suportes, carcaças, gabaritos, moldes/matrizes, implementos agrícolas e protótipos funcionais.

---

## 4. Higiene do Repositório

- Respeitar `.editorconfig`: codificação **UTF-8**, quebra de linha **LF** (`\n`), indentação com espaços (4 para HTML/CSS/JS; 2 para YAML/JSON/Markdown) e linha em branco ao final dos arquivos.
- Não versionar arquivos temporários, de sistema operacional, configurações locais de IDE ou credenciais (respeitar `.gitignore`).
- Evitar dados temporais hardcoded que envelhecem rapidamente (como ano fixo de copyright sem atualização ou placeholders de `placehold.co` em produção).
