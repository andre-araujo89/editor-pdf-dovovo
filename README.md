# Editor de PDF do Vovô

Editor de PDF original, de código aberto, para ler, organizar e editar documentos PDF.
Tudo roda no seu computador: os arquivos não são enviados para nenhum servidor.

## O que já faz

- Abrir um ou vários PDFs (botão **Abrir**, `Ctrl+O`, ou arrastando os arquivos para a janela)
- Ver as páginas com zoom e miniaturas, e ir direto para uma página
- Buscar texto no documento (`Ctrl+F`), sem diferenciar acentos e maiúsculas
- **Juntar PDF**: insere outro PDF depois da página atual
- Reordenar páginas arrastando as miniaturas
- Girar e excluir páginas (selecione várias com `Ctrl` ou `Shift`)
- **Extrair páginas** para um novo PDF (ex.: `1-3, 5, 8-`)
- **Dividir** o PDF em vários arquivos, a cada N páginas
- Desfazer e refazer (`Ctrl+Z`, `Ctrl+Y`)
- Salvar uma cópia (`Ctrl+S`)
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
2. Preencher formulários e assinar (assinatura desenhada ou imagem)
3. Aplicativo de desktop (Tauri) para Windows, macOS e Linux
4. OCR, edição do texto original, assinatura digital com certificado, conversão para Word e imagem

## Como rodar

Requer [Node.js](https://nodejs.org) 22 ou mais novo.

```bash
npm install
npm run dev      # abre em http://localhost:5173
npm test         # testes
npm run build    # gera a versão final em dist/
```

## Tecnologia

React + TypeScript + Vite, [PDF.js](https://mozilla.github.io/pdf.js/) para exibir e
[pdf-lib](https://pdf-lib.js.org/) para editar. Todas as dependências têm licença livre (MIT/Apache-2.0).
