# Aplicativos de computador

Um repositório, três instaladores para Windows e Mac:

| Aplicativo | Para quem | Configuração | Arquivos na versão |
|---|---|---|---|
| **Feliz Cristais Gestão** | a loja Feliz Cristais | `package.json` | `Feliz-Cristais-Gestao-Setup.exe`, `Feliz-Cristais-Gestao-Mac.dmg` |
| **Gestor da loja** | as outras lojas (mesmo programa, ícone neutro até entrar na loja) | `gestor/electron-builder.json` | `Gestor-da-Loja-Setup.exe`, `Gestor-da-Loja-Mac.dmg` |
| **Acendia Impressão** | computador que só imprime | `impressao/electron-builder.json` | `Acendia-Impressao-Setup.exe`, `Acendia-Impressao-Mac.dmg` |

Quem tem a versão 2 do Feliz Cristais Gestão recebe a 3 sozinho: endereço, impressora, fila de envio e ajustes continuam.

## Gestor da loja

- Abre o painel com o nome, a logo e a cor da loja. Na primeira vez pede o endereço dela; depois é o login normal do painel.
- **Sem internet**: as telas já abertas continuam abrindo, e produtos, clientes, pedidos abertos, agenda e contas ficam guardados para consulta.
  O que for salvo entra numa fila numerada e só sai dela quando a loja confirma que gravou.
- **Conflito**: se alguém mudou o mesmo campo na loja, os dois valores aparecem lado a lado e a pessoa escolhe. Nada é trocado em silêncio.
- **Cópia da loja**: todo dia, numa pasta ou pendrive, trancada com senha, com cadastros, pedidos, financeiro, fotos e XML.
  Cada cópia é aberta e conferida depois de gravar. Ficam as 7 últimas e uma por semana do último mês.
- **Impressão**: o mesmo motor do Acendia Impressão. A chave da loja entra sozinha com o login.

### Restaurante sem internet

Para a loja com o módulo **Pedido na mesa**. Na aba **Restaurante**, um toque liga a central: este computador passa a atender os tablets das mesas,
a tela da cozinha e os celulares do garçom pelo Wi-Fi da loja, no endereço que aparece na tela (porta 8787).

- Com internet, a central só repassa: quem responde é a loja.
- Sem internet, ela responde com o salão guardado, anota cada toque no cofre antes de confirmar e imprime a conta e o pedido da cozinha nas impressoras daqui.
- Quando a internet volta, os toques vão para a loja na ordem em que aconteceram, uma vez só. O que a loja não aceitar fica na aba, com o motivo e o botão de tentar de novo.
- Só aparelho ligado pelo painel entra, só pela rede da loja, e nada do painel abre por esse endereço.

As regras do salão (`shared/mesa-core.js`) são as mesmas do site: o arquivo é cópia de `assets/js/mesa-core.js` da loja, e `tests/hub.test.js` avisa quando um muda e o outro não.

## Acendia Impressão

- Liga na loja com o código de 6 números mostrado em *Impressão* no painel.
- Acha a impressora no cabo ou na rede, manda o teste e deixa ajustada. Fala direto com térmicas ESC/POS (Epson TM-T20, TM-T20X e compatíveis),
  em 58 ou 80 mm, com corte, gaveta e QR Code. Impressora comum imprime pela janela do sistema.
- A fila fica no computador: sem papel, tampa aberta ou cabo solto, o cupom espera e sai depois.

## Primeira abertura

- Windows: se aparecer "O Windows protegeu o computador", clique em *Mais informações › Executar assim mesmo*.
- Mac: botão direito no aplicativo › *Abrir* › *Abrir*.

Os avisos aparecem porque os aplicativos ainda não têm certificado de desenvolvedor da Microsoft e da Apple.
No Mac, a atualização automática também depende desse certificado: até lá, instale a versão nova por cima.

## Pastas

| Pasta | O que tem |
|---|---|
| `shared/` | motor de impressão (comandos da térmica, fila, transporte) e a base das telas (`shared/ui`) |
| `src/` | Gestor: janela, trabalho sem internet (`offline.js`, `forms.js`, `consulta.js`), cópia (`backup.js`), cofre local (`vault.js`), restaurante sem internet (`hub.js`) |
| `impressao/` | Acendia Impressão |
| `gestor/` | instalador do Gestor da loja |
| `tests/` | testes com loja e impressora de mentira |

O lado do servidor fica no repositório da loja: `admin/gestor.php`, `includes/gestor.php`, `admin/print_api.php` e `includes/printing.php`.

## Desenvolvimento

```bash
npm install
npm start                 # Gestor
npm run impressao         # Acendia Impressão
npm test                  # testes sem janela
npm run dist              # também: dist:gestor e dist:impressao
```

Testes com janela, contra uma loja local: `tests/e2e-gestor.js`, `tests/e2e-restaurante.js` e `tests/e2e-impressao.js` (as variáveis estão no começo de cada arquivo).

## Lançar uma versão nova

1. Mude `version` no `package.json` e escreva as novidades em `build/release-notes.md`.
2. Faça commit e crie a tag com o mesmo número: `git tag v3.0.1 && git push --follow-tags`.
3. O GitHub Actions testa, compila os três e publica em Releases. **Os aplicativos instalados nas lojas se atualizam sozinhos.**
