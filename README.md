# Rubrica

Editor de PDF original, de código aberto, para ler, organizar e editar documentos PDF.
Tudo roda no seu computador: os arquivos não são enviados para nenhum servidor.

## Instalar

Baixe o instalador na página [Releases](../../releases) do repositório:

- **Windows**: o arquivo que termina em `-setup.exe`. Depois de instalado, os PDFs podem ser abertos com
  dois cliques (escolha "Rubrica" em *Abrir com* e marque para usar sempre).
  Quem já tinha a versão antiga com o nome "Editor de PDF" pode desinstalá-la em *Configurações > Aplicativos*
  depois de instalar o Rubrica.
- **macOS**: o arquivo `.dmg`.
- **Linux**: o `.deb` ou o `.AppImage`.

Para gerar uma nova versão, rode o fluxo **Aplicativo** em *Actions* (botão *Run workflow*).

## O que já faz

- Abrir um ou vários PDFs (botão **Abrir**, `Ctrl+O`, ou arrastando os arquivos para a janela)
- Ver as páginas com zoom e miniaturas, e ir direto para uma página
- Buscar texto no documento (`Ctrl+F`), sem diferenciar acentos e maiúsculas
- **Juntar PDF**: insere outro PDF depois da página atual
- Reordenar páginas arrastando as miniaturas
- Girar e excluir páginas (selecione várias com `Ctrl` ou `Shift`)
- **Extrair páginas** para um novo PDF (ex.: `1-3, 5, 8-`)
- **Dividir** o PDF em vários arquivos, a cada N páginas
- **Editar texto**: clique em qualquer parágrafo ou linha da página e altere o que está escrito, direto na página,
  como num editor de documentos. O novo texto usa fonte, tamanho e cor parecidos com os originais, e o texto antigo
  é apagado do arquivo. Quando não dá para apagar com segurança (texto dentro de objetos, fontes sem medidas),
  o antigo é coberto com a cor do fundo
- **Texto**: clique em qualquer lugar e digite (útil para preencher formulários que não têm campos)
- Preencher formulários PDF (texto, caixas de seleção, opções e listas). Ao salvar o próprio arquivo, o
  formulário continua editável; ao juntar ou reorganizar páginas, os campos preenchidos viram texto fixo
- **Assinar**: desenhe, digite ou use a imagem da sua assinatura, e guarde para usar de novo.
  É uma assinatura visual, não uma assinatura digital com certificado
- Desfazer e refazer (`Ctrl+Z`, `Ctrl+Y`)
- Salvar uma cópia (`Ctrl+S`)
- **Imprimir** (`Ctrl+P`), já com comentários, textos editados e formulários preenchidos
- **Senha**: abre PDFs protegidos (pede a senha) e salva com senha para abrir (AES-256). Um PDF aberto com senha continua com ela ao salvar, até você trocar ou remover
- **Tarjar**: tarja preta que apaga de vez do arquivo salvo o texto, os campos e os comentários que estão embaixo. Se a tarja passar por cima de uma imagem, aquela página é salva como imagem, para a parte tarjada da foto também sumir
- **Cabeçalho e rodapé**: cabeçalho, rodapé, números de página (`Página {n} de {total}`), data e marca d'água em todas as páginas, sempre em pé mesmo em páginas giradas
- **Reconhecer texto** (OCR): nas páginas escaneadas, acha o texto (português e inglês) e o grava invisível por cima da imagem, para buscar, selecionar e copiar. Funciona sem internet
- **Exportar**: para Word (.docx), com o texto em parágrafos, negrito, itálico e tamanhos, ou como imagens PNG/JPG de cada página (96, 150 ou 300 dpi)
- **Carimbos** (Aprovado, Pago, Recebido, Confidencial, Confere com o original…), com ou sem data
- **Links**: área clicável que abre um endereço da internet ou vai para outra página
- **Marcadores**: lista lateral com o índice do PDF; adicionar, renomear, mudar de nível e excluir
- **Criar PDF de fotos**: abra ou arraste fotos (JPG, PNG, WebP…) e cada uma vira uma página A4
- **Reduzir tamanho**: salva uma cópia menor, diminuindo as fotos (três níveis de qualidade)
- **Recortar**: arraste sobre a parte da página que deve ficar (só esta página ou todas); um clique numa página recortada tira o recorte
- **Certificado digital**: assina com certificado A1 (.pfx/.p12, como e-CPF e e-CNPJ), com selo visível opcional; o arquivo assinado é salvo como cópia
- Comentar e desenhar: destacar, sublinhar, riscar, notas, caixas de texto, caneta,
  retângulo, elipse, linha e seta, com cores e espessuras. No modo **Selecionar** dá para
  mover, recolorir, editar (duplo clique em texto ou nota) e excluir (`Delete`) as marcações.
  Ao salvar, as notas viram comentários do PDF e o resto é aplicado na página.
- Destacar, sublinhar e riscar encaixam nas linhas de texto quando você arrasta sobre ele
- Inserir imagens (PNG, JPG, WebP, GIF, SVG…) clicando ou arrastando na página, e redimensionar pelo canto
- **Cobrir** com caixa branca. Atenção: isso esconde o conteúdo, mas o texto por baixo continua no arquivo
  (a remoção definitiva, tipo tarja, é uma etapa futura)

## Próximas etapas

1. Marcações que continuam editáveis em outros leitores e tarja definitiva (remove o texto)
2. OCR, edição do texto original, assinatura digital com certificado, conversão para Word e imagem

## Como rodar

Requer [Node.js](https://nodejs.org) 22 ou mais novo.

```bash
npm install
npm run dev      # abre em http://localhost:5173
npm test         # testes
npm run build    # gera a versão web em dist/
npm run app      # abre como aplicativo de desktop (precisa do Rust)
npm run app:build  # gera o instalador do seu sistema em src-tauri/target/release/bundle/
```

O aplicativo de desktop usa [Tauri](https://tauri.app). Para compilar localmente instale o
[Rust](https://www.rust-lang.org/tools/install) e, no Linux, as
[dependências do sistema](https://v2.tauri.app/start/prerequisites/).

## Tecnologia

React + TypeScript + Vite, [PDF.js](https://mozilla.github.io/pdf.js/) para exibir e
[pdf-lib](https://pdf-lib.js.org/) para editar. Todas as dependências têm licença livre (MIT/Apache-2.0).
