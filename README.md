# ? PERFIL Universitário — 10 Dicas (PT / EN)

Jogo de adivinhação **multiplayer por turnos** inspirado no clássico *Perfil*, desenvolvido em HTML, CSS e JavaScript puro (100% offline/estático), com **1.050 cartas bilíngues** em **Português e Inglês** e trilha sonora personalizável.

> 🎮 **Jogar no navegador (GitHub Pages):** https://alexrios21.github.io/Perfil/

---

## Como funciona o jogo

### 1. Configuração da partida
- Cadastre de **1 a 12 jogadores** na tela inicial.
- O jogo sorteia automaticamente a **ordem fixa de turnos** (você pode sortear novamente antes de começar).
- Se fechar o navegador no meio do jogo, a partida fica salva localmente (`localStorage`) e aparece um banner **Continuar Partida** ao reabrir.

### 2. Categorias e Baralho (1.050 cards)
O baralho conta com **7 categorias** (150 cartas cada, com **10 dicas** por carta, organizadas da mais difícil para a mais fácil):
- **Pessoa** (*Person*)
- **Lugar** (*Place*)
- **Animal** (*Animal*)
- **Objeto** (*Object*)
- **Filmes e Séries** (*Movies & Series*)
- **Eventos Históricos** (*Historical Events*)
- **★ Especial** (*Special*) — exibe uma **Dica 0** com o tema inicial no topo do card.

Você pode jogar com **Todas (1.050)** ou filtrar por uma categoria específica a qualquer momento.

### 3. Regras, Turnos e Pontuação
1. Na sua vez, clique em uma das **10 faixas coloridas** (1 a 10) para revelar uma dica.
2. Depois de revelar a dica, escolha:
   - **✔ Chutar!**: digite seu palpite.
   - **✖ Passar**: passa a vez para o próximo jogador da sequência.
3. **Pontuação por acerto:** quanto menos dicas estiverem abertas, mais pontos você ganha:
   - 1 dica aberta = **10 pontos**
   - 2 dicas abertas = **9 pontos**
   - ...
   - 10 dicas abertas = **1 ponto**
4. **Se errar o chute:** o erro é contabilizado, aparece uma das **24 frases humorísticas de erro** e a vez passa para o próximo jogador.
5. **Vitória:** o primeiro jogador a atingir **100 pontos** vence e abre a tela de **Ranking Final**! Durante o jogo, clique em **🏆 Ranking** para acompanhar a classificação parcial.

### 4. Comparação inteligente e modo bilíngue (PT / EN)
- Use o **botão com as bandeiras (PT / EN)** no canto superior direito para alternar o idioma **ao vivo** — toda a interface, categorias, dicas e mensagens mudam na hora sem perder a partida.
- Na hora de chutar, o jogo:
  - **Aceita respostas em Português ou Inglês** independentemente do idioma selecionado na tela;
  - Ignora acentos, maiúsculas/minúsculas, artigos e palavras de ligação;
  - Reconhece aliases e um dicionário de sinônimos (PT e EN);
  - Tolera até **1 letra digitada errada** (distância de Levenshtein ≤ 1).

---

## Como jogar localmente (no seu PC)

Não precisa instalar servidor nem dependências:
1. Baixe o projeto clicando em **Code → Download ZIP** (e extraia a pasta) ou clone via Git:
   ```powershell
   git clone https://github.com/alexrios21/Perfil.git
   ```
2. Abra o arquivo **`index.html`** com dois cliques em qualquer navegador moderno (Chrome, Edge, Firefox, Safari).

---

## Como personalizar as músicas do jogo (`songs/` e `atualizar_musicas.bat`)

O jogo toca automaticamente, em ordem aleatória (volume inicial em 30%, sem repetir faixas até o fim da playlist), todas as músicas da pasta **`songs/`**. Durante a partida, você pode silenciar/reativar clicando em **🔊 Música** ou avançar para a próxima faixa com **⏭**.

Formatos de áudio suportados: **`.mp3`**, **`.wav`**, **`.ogg`** e **`.m4a`**.

### Como adicionar novas músicas
1. Abra a pasta **`songs/`** dentro do projeto.
2. Copie para lá os arquivos de música do seu gosto (`.mp3`, `.wav`, `.ogg` ou `.m4a`).
3. Volte para a pasta principal do projeto e dê **dois cliques em `atualizar_musicas.bat`**.
4. Aguarde aparecer a mensagem *"Arquivo dados\musicas.js atualizado com sucesso!"* e recarregue o `index.html` no navegador (`F5`).

### Como remover músicas
1. Abra a pasta **`songs/`** e apague os arquivos que você não quiser mais ouvir.
2. Dê **dois cliques em `atualizar_musicas.bat`** para atualizar a lista.
3. Recarregue o `index.html` no navegador (`F5`).

> **Por que é preciso rodar o `atualizar_musicas.bat`?**
> Por motivos de segurança, navegadores não permitem que um `index.html` aberto diretamente do disco liste os arquivos de uma pasta sozinho. O script `atualizar_musicas.bat` faz essa leitura pelo Windows e gera automaticamente o arquivo `dados/musicas.js` com a lista atualizada da pasta `songs/`.
>
> *Dica:* se você quiser jogar **sem nenhuma música**, basta esvaziar a pasta `songs/` e rodar o `atualizar_musicas.bat` uma vez — o jogo continua funcionando normalmente.

---

## Estrutura do projeto

```text
Perfil/
├── index.html               # Estrutura das telas (Setup, Jogo, Modais e Vitória)
├── style.css                # Estilo visual, paleta das 10 faixas e responsividade
├── game.js                  # Lógica do jogo, turnos, pontuação, áudio e comparação bilíngue
├── atualizar_musicas.bat    # Script Windows que sincroniza songs/ -> dados/musicas.js
├── validar.py               # Validador centralizado do projeto (cartas, i18n, músicas, testes)
├── dados/
│   ├── i18n.js              # Textos da interface e 24 frases de erro (PT e EN)
│   ├── musicas.js           # Lista gerada automaticamente pelo atualizar_musicas.bat
│   ├── pessoas.js           # 150 cards (PT)
│   ├── lugares.js           # 150 cards (PT)
│   ├── animais.js           # 150 cards (PT)
│   ├── objetos.js           # 150 cards (PT)
│   ├── filmes_series.js     # 150 cards (PT)
│   ├── eventos_historicos.js# 150 cards (PT)
│   ├── especial.js          # 150 cards (PT)
│   └── en/                  # Traduções em Inglês dos 7 bancos (1.050 cards)
└── songs/                   # Arquivos de áudio da trilha sonora
```

---

## Validação do projeto (para desenvolvedores)

Após editar cartas, traduções, interface ou músicas, você pode verificar toda a integridade do projeto com um único comando:

```powershell
python validar.py
```

O script valida automaticamente: codificação UTF-8, sincronização de IDs entre HTML e `game.js`, chaves de tradução `i18n`, sintaxe de JS/CSS, integridade dos 1.050 cards PT e EN (10 dicas, sem duplicatas nem spoilers), sincronização entre `songs/` e `dados/musicas.js`, limites do GitHub e testes da comparação bilíngue.
