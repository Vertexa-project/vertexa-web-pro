# Prova dos PDFs no navegador (Quadro #3180, D230)

Os testes do `npm run pdf:rules` rodam em Node puro. O profissional gera o PDF no navegador, então a prova que vale é a gerada
**dentro de um Chrome**, pelo mesmo pipeline do build do site.

- `npm run pdf:browser` compila `entry.tsx` com a configuração do site (`vite.config.ts`: manualChunks, minificação, fontes por URL),
  abre num Chrome headless (Playwright), gera os PDFs lá dentro e lê o **arquivo** com o pdfjs. Falha (código 1) se aparecer palavra
  partida, Helvetica, ponto solto na receita, foto que vira `data:` inválido ou tela do painel fora do Geist.
  Variáveis: `CHROME_PATH` (outro Chrome), `PLAYWRIGHT_CORE` (caminho do `playwright-core`), `PDF_BROWSER_OUT` (onde ficam os PDFs).
- `run.cjs OUT [nomes]` gera as 18 telas do painel (ou só as que casam com os nomes) no navegador; `APP_ORIGIN=https://...` roda dentro da
  página do site (mesmo origin); `LAB_BROWSER=firefox|webkit` troca o motor.
- `fonts-add-newline.py` mapeia o `\n` ao glifo do espaço nas fontes (sem isso o `\n` abre um trecho em Helvetica). Idempotente.

Causa que o teste trava: o react-pdf só quebra linha no espaço comum (U+0020) e só desenha o que o cmap do Geist tem. NBSP, espaço fino,
ZWSP, hífen opcional, BOM, CR/LF, tab vindos do banco ou da IA viravam uma "palavra" gigante (quebra no meio dela, na borda da linha) ou um trecho em
Helvetica. `fontSafe` (src/lib/pdf/pdfText.tsx) normaliza tudo isso antes do layout.
