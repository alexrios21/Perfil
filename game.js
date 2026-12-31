/* =========================================================
PERFIL UNIVERSITÁRIO — Lógica do Jogo (Multiplayer por Turnos)
1.050 cartas (7 categorias x 150) • Bilíngue (PT / EN)
Cadastro de jogadores + sorteio da ordem inicial
Alternância de turnos a cada dica/palpite • Meta de 100 pontos
Ranking durante o jogo e Tela Final de Vitória em letras grandes
Comparação inteligente bilíngue: aceita respostas em PT e EN
independentemente do idioma ativo, ignora artigos/palavras de ligação,
usa dicionário de sinônimos (PT e EN) e tolera até 1 letra errada
========================================================= */

(function () {
    "use strict";

    const STORAGE_KEY = "perfil_universitario_v2_state";
    const LANG_STORAGE_KEY = "perfil_universitario_lang";
    const META_PONTOS = 100;
    const MIN_JOGADORES = 1;
    const MAX_JOGADORES = 12;
    const VOLUME_MUSICA = 0.30; // 30% do volume

    // Lista de músicas da pasta songs/ (carregada de dados/musicas.js — rode atualizar_musicas.bat ao adicionar novas)
    const PLAYLIST_SONGS = Array.isArray(window.PERFIL_MUSICAS) ? window.PERFIL_MUSICAS.slice() : [];

    // ---------- Internacionalização (PT / EN) ----------
    const I18N_DICT = window.PERFIL_I18N || { pt: {}, en: {} };

    function carregarIdiomaSalvo() {
        try {
            const saved = localStorage.getItem(LANG_STORAGE_KEY);
            if (saved === "en" || saved === "pt") return saved;
        } catch (_) { }
        return "pt";
    }

    let currentLang = carregarIdiomaSalvo();

    function salvarIdioma(lang) {
        try {
            localStorage.setItem(LANG_STORAGE_KEY, lang);
        } catch (_) { }
    }

    function t(key, vars) {
        const pack = I18N_DICT[currentLang] || I18N_DICT.pt || {};
        const fallback = I18N_DICT.pt || {};
        let val = pack[key] !== undefined ? pack[key] : fallback[key];
        if (typeof val !== "string") return val !== undefined ? val : key;
        if (vars && typeof vars === "object") {
            Object.keys(vars).forEach((k) => {
                val = val.replace(new RegExp(`\\{${k}\\}`, "g"), String(vars[k]));
            });
        }
        return val;
    }

    function nomeCategoria(cat, semEstrela) {
        const dictKey = semEstrela ? "categoriesPlain" : "categories";
        const mapa = (I18N_DICT[currentLang] && I18N_DICT[currentLang][dictKey])
            || (I18N_DICT.pt && I18N_DICT.pt[dictKey])
            || {};
        return mapa[cat] || cat;
    }

    function formatarOrdinal(pos) {
        if (currentLang === "en") {
            const mod100 = pos % 100;
            if (mod100 >= 11 && mod100 <= 13) return `${pos}th`;
            const mod10 = pos % 10;
            if (mod10 === 1) return `${pos}st`;
            if (mod10 === 2) return `${pos}nd`;
            if (mod10 === 3) return `${pos}rd`;
            return `${pos}th`;
        }
        return `${pos}º`;
    }

    function obterMensagensErro() {
        const pack = I18N_DICT[currentLang] || I18N_DICT.pt || {};
        const lista = Array.isArray(pack.errorMessages) && pack.errorMessages.length > 0
            ? pack.errorMessages
            : ["Errou!"];
        return lista;
    }

    // Carrega todos os 7 bancos em Português em um único baralho
    function carregarTodasAsCartas() {
        const b = window.PERFIL_BANCOS || {};
        return [
            ...(b.pessoas || []),
            ...(b.lugares || []),
            ...(b.animais || []),
            ...(b.objetos || []),
            ...(b.filmes_series || []),
            ...(b.eventos_historicos || []),
            ...(b.especial || [])
        ];
    }

    // Carrega o mapa de traduções em Inglês (indexado por id da carta)
    function carregarMapaTraducoesEn() {
        const b = window.PERFIL_BANCOS_EN || {};
        const mapa = new Map();
        const bancos = [
            b.pessoas,
            b.lugares,
            b.animais,
            b.objetos,
            b.filmes_series,
            b.eventos_historicos,
            b.especial
        ];
        bancos.forEach((lista) => {
            if (!Array.isArray(lista)) return;
            lista.forEach((item) => {
                if (item && item.id) {
                    mapa.set(item.id, item);
                }
            });
        });
        return mapa;
    }

    // Algoritmo de Fisher-Yates para embaralhamento justo
    function shuffle(array) {
        const arr = array.slice();
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    }

    // Escapa HTML ao inserir nomes de jogadores em innerHTML
    function escapeHtml(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    // Normalização de texto (remove acentos, pontuação e espaços duplicados; preserva π como pi)
    function normalizarTexto(str) {
        return String(str || "")
            .toLowerCase()
            .replace(/π/g, " pi ")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^a-z0-9\s]/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    }

    // Artigos, preposições e palavras de ligação ignoradas em nomes compostos (PT e EN)
    const PALAVRAS_LIGACAO = new Set([
        "o", "a", "os", "as", "um", "uma", "uns", "umas",
        "de", "do", "da", "dos", "das", "dum", "duma",
        "em", "no", "na", "nos", "nas", "num", "numa",
        "ao", "aos", "com", "sem", "por", "pelo", "pela", "pelos", "pelas",
        "para", "pra", "pro", "pros", "pras",
        "e", "ou", "entre", "sobre", "contra", "sob", "ate", "apos",
        "the", "an", "of", "and", "or", "in", "on", "at", "to", "for", "with", "by", "from"
    ]);

    // Dicionário de sinônimos para palavras-chave de nomes compostos e eventos (PT e EN)
    const GRUPOS_SINONIMOS = [
        // Português
        ["captura", "prisao", "detencao", "deposicao", "apreensao", "aprisionamento", "sequestro"],
        ["depressao", "crise", "quebra", "crash", "colapso", "recessao"],
        ["explosao", "erupcao", "detonacao", "estouro"],
        ["extincao", "desaparecimento", "aniquilacao", "exterminio"],
        ["guerra", "conflito", "batalha", "invasao"],
        ["tarifaria", "comercial", "tarifas", "taxacao", "tarifaco"],
        ["missao", "programa", "projeto", "expedicao", "operacao"],
        ["revolucao", "revolta", "levante", "insurreicao"],
        ["era", "idade", "periodo", "epoca"],
        ["glacial", "gelo", "glaciacao"],
        ["pandemia", "epidemia", "surto"],
        ["olimpiadas", "olimpiada", "jogos"],
        ["queda", "derrubada", "ruina", "colapso"],
        ["descoberta", "descobrimento", "chegada"],
        ["independencia", "emancipacao", "libertacao"],
        ["abolicao", "fim", "extincao"],
        ["atentado", "ataque", "ataques", "atentados"],
        ["assassinato", "homicidio", "morte", "execucao"],
        ["terremoto", "sismo", "tremor"],
        ["tsunami", "maremoto"],
        ["naufragio", "afundamento"],
        ["incendio", "fogo", "queima"],
        ["tratado", "acordo", "pacto", "convencao"],
        ["pouso", "alunissagem", "chegada"],
        ["proclamacao", "declaracao", "instauracao"],
        ["acidente", "desastre", "tragedia", "catastrofe"],
        // Inglês
        ["capture", "arrest", "detention", "deposition", "seizure", "kidnapping"],
        ["depression", "crisis", "crash", "collapse", "recession"],
        ["explosion", "eruption", "detonation", "blast"],
        ["extinction", "disappearance", "annihilation", "extermination"],
        ["war", "conflict", "battle", "invasion"],
        ["tariff", "trade", "tariffs", "taxation"],
        ["mission", "program", "project", "expedition", "operation"],
        ["revolution", "revolt", "uprising", "rebellion", "insurrection"],
        ["era", "age", "period", "epoch"],
        ["glacial", "ice", "glaciation"],
        ["pandemic", "epidemic", "outbreak"],
        ["olympics", "olympic", "games"],
        ["fall", "collapse", "downfall", "ruin"],
        ["discovery", "arrival", "finding"],
        ["independence", "emancipation", "liberation"],
        ["abolition", "end", "ending"],
        ["attack", "attacks", "bombing", "assault"],
        ["assassination", "murder", "homicide", "killing", "death", "execution"],
        ["earthquake", "quake", "tremor"],
        ["tsunami", "tidal"],
        ["sinking", "shipwreck"],
        ["fire", "blaze", "inferno"],
        ["treaty", "accord", "agreement", "pact", "convention"],
        ["landing", "moonlanding", "touchdown", "arrival"],
        ["proclamation", "declaration", "establishment"],
        ["accident", "disaster", "tragedy", "catastrophe"],
        ["movie", "film"],
        ["series", "show"],
        ["king", "monarch", "emperor"],
        ["queen", "empress"]
    ];

    const MAPA_SINONIMOS = new Map();
    GRUPOS_SINONIMOS.forEach((grupo) => {
        grupo.forEach((palavra) => {
            if (!MAPA_SINONIMOS.has(palavra)) {
                MAPA_SINONIMOS.set(palavra, new Set());
            }
            const conj = MAPA_SINONIMOS.get(palavra);
            grupo.forEach((p) => conj.add(p));
        });
    });

    function removerArtigoInicial(str) {
        return str.replace(/^(o|a|os|as|um|uma|uns|umas|the|an)\s+/i, "").trim();
    }

    function extrairPalavrasPrincipais(str) {
        const tokens = str.split(" ").filter(Boolean);
        if (tokens.length <= 1) return tokens;
        const filtrados = tokens.filter((t) => !PALAVRAS_LIGACAO.has(t));
        return filtrados.length > 0 ? filtrados : tokens;
    }

    // Distância de Levenshtein para tolerar até 1 letra errada
    function levenshtein(a, b) {
        if (a === b) return 0;
        const m = a.length;
        const n = b.length;
        if (m === 0) return n;
        if (n === 0) return m;
        const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
        for (let i = 0; i <= m; i++) dp[i][0] = i;
        for (let j = 0; j <= n; j++) dp[0][j] = j;
        for (let i = 1; i <= m; i++) {
            for (let j = 1; j <= n; j++) {
                const custo = a[i - 1] === b[j - 1] ? 0 : 1;
                dp[i][j] = Math.min(
                    dp[i - 1][j] + 1,
                    dp[i][j - 1] + 1,
                    dp[i - 1][j - 1] + custo
                );
            }
        }
        return dp[m][n];
    }

    function palavrasEquivalentes(w1, w2) {
        if (w1 === w2) return true;
        if (w2.length >= 3 && levenshtein(w1, w2) <= 1) return true;
        const sins1 = MAPA_SINONIMOS.get(w1);
        if (sins1) {
            if (sins1.has(w2)) return true;
            for (const s of sins1) {
                if (s.length >= 4 && levenshtein(s, w2) <= 1) return true;
            }
        }
        const sins2 = MAPA_SINONIMOS.get(w2);
        if (sins2) {
            if (sins2.has(w1)) return true;
            for (const s of sins2) {
                if (s.length >= 4 && levenshtein(w1, s) <= 1) return true;
            }
        }
        return false;
    }

    function tokensPrincipaisBatem(tokensChute, tokensAlvo) {
        if (tokensChute.length === 0 || tokensChute.length !== tokensAlvo.length) {
            return false;
        }
        for (let i = 0; i < tokensAlvo.length; i++) {
            if (!palavrasEquivalentes(tokensChute[i], tokensAlvo[i])) {
                return false;
            }
        }
        return true;
    }

    // Estado do baralho (PT + mapa EN)
    const ALL_CARDS = carregarTodasAsCartas();
    const EN_CARDS_BY_ID = carregarMapaTraducoesEn();
    const PT_CARDS_BY_ID = new Map(ALL_CARDS.map((c) => [c.id, c]));

    function obterCardNoIdioma(card, lang) {
        if (!card) return null;
        const idioma = lang || currentLang;
        if (idioma === "en") {
            const en = EN_CARDS_BY_ID.get(card.id);
            if (en) {
                return {
                    id: card.id,
                    categoria: card.categoria,
                    resposta: en.resposta || card.resposta,
                    aliases: Array.isArray(en.aliases) ? en.aliases : (card.aliases || []),
                    temas: Array.isArray(en.temas) && en.temas.length > 0 ? en.temas : card.temas,
                    dica0: en.dica0 || card.dica0,
                    dicas: Array.isArray(en.dicas) && en.dicas.length === 10 ? en.dicas : card.dicas
                };
            }
        }
        return card;
    }

    // Verifica se o chute está correto aceitando AMBOS os idiomas (PT e EN),
    // ignorando artigos/palavras de ligação, usando sinônimos (PT e EN) e tolerando até 1 letra errada
    function verificarResposta(chuteBruto, card) {
        const chute = normalizarTexto(chuteBruto);
        if (!chute) return false;
        const chuteSemArtigo = removerArtigoInicial(chute);
        const tokensChute = extrairPalavrasPrincipais(chute);
        const chutePrincipal = tokensChute.join(" ");

        const enCard = card && card.id ? EN_CARDS_BY_ID.get(card.id) : null;
        const brutos = [
            card.resposta,
            ...(card.aliases || []),
            ...(enCard ? [enCard.resposta, ...(enCard.aliases || [])] : [])
        ];

        const candidatos = Array.from(new Set(brutos.map(normalizarTexto).filter(Boolean)));

        for (const alvo of candidatos) {
            const alvoSemArtigo = removerArtigoInicial(alvo);
            const tokensAlvo = extrairPalavrasPrincipais(alvo);
            const alvoPrincipal = tokensAlvo.join(" ");

            const pares = [
                [chute, alvo],
                [chuteSemArtigo, alvoSemArtigo],
                [chutePrincipal, alvoPrincipal]
            ];

            for (const [s1, s2] of pares) {
                if (!s1 || !s2) continue;
                if (s1 === s2) return true;
                if (s2.length >= 3 && levenshtein(s1, s2) <= 1) {
                    return true;
                }
            }

            if (tokensPrincipaisBatem(tokensChute, tokensAlvo)) {
                return true;
            }
        }
        return false;
    }

    let state = {
        categoriaAtiva: "Todas",
        playedIds: [],
        jogadores: [], // [{ nome, pontos, acertos, erros }]
        indiceJogadorAtual: 0,
        partidaIniciada: false,
        partidaFinalizada: false,
        vencedorNome: "",
        vencedorPontos: 0,
        ultimaRespostaVencedora: "",
        ultimaRespostaVencedoraId: ""
    };

    let nomesPendentes = [];
    let ordemSorteadaTemp = [];
    let filaBaralho = [];
    let cardAtual = null;
    let temaEspecialIndex = 0;
    let dicasAbertas = new Set();
    let ultimaDicaAberta = null;
    let fase = "escolher"; // "escolher" | "decidir" | "encerrado"
    let venceuUltimaRodada = false;
    let telaAtual = "setup"; // "setup" | "game" | "victory"
    let estadoBannerAtual = null;
    let estadoFeedbackAtual = null;
    let filaFrasesErro = shuffle(obterMensagensErro());

    // Elementos da DOM — Idioma
    const elBtnToggleLang = document.getElementById("btn-toggle-lang");
    const elLangOptPt = document.getElementById("lang-opt-pt");
    const elLangOptEn = document.getElementById("lang-opt-en");

    // Elementos da DOM — Telas
    const elSetupScreen = document.getElementById("setup-screen");
    const elGameScreen = document.getElementById("game-screen");
    const elVictoryScreen = document.getElementById("victory-screen");

    // Elementos da DOM — Setup
    const elSetupSubtitle = document.getElementById("setup-subtitle");
    const elResumeBox = document.getElementById("resume-box");
    const elResumeSummary = document.getElementById("resume-summary");
    const elBtnResumeGame = document.getElementById("btn-resume-game");
    const elSetupFormPanel = document.getElementById("setup-form-panel");
    const elSetupForm = document.getElementById("setup-form");
    const elBtnCountMinus = document.getElementById("btn-count-minus");
    const elBtnCountPlus = document.getElementById("btn-count-plus");
    const elPlayerCountInput = document.getElementById("player-count-input");
    const elQuickCounts = document.getElementById("quick-counts");
    const elPlayerNamesList = document.getElementById("player-names-list");
    const elSetupError = document.getElementById("setup-error");
    const elOrderRevealPanel = document.getElementById("order-reveal-panel");
    const elDrawnOrderList = document.getElementById("drawn-order-list");
    const elBtnBackSetup = document.getElementById("btn-back-setup");
    const elBtnReshuffleOrder = document.getElementById("btn-reshuffle-order");
    const elBtnStartMatch = document.getElementById("btn-start-match");

    // Elementos da DOM — Jogo
    const elCurrentPlayerName = document.getElementById("current-player-name");
    const elScorePts = document.getElementById("score-points");
    const elScoreHits = document.getElementById("score-hits");
    const elScoreMisses = document.getElementById("score-misses");
    const elDeckProgress = document.getElementById("deck-progress");
    const elDeckSubtitle = document.getElementById("deck-subtitle");
    const elTurnOrderBar = document.getElementById("turn-order-bar");
    const elBtnFilterAll = document.getElementById("btn-filter-all");
    const elCategoryFilters = document.getElementById("category-filters");
    const elBtnToggleMusic = document.getElementById("btn-toggle-music");
    const elBtnNextMusic = document.getElementById("btn-next-music");
    const elBtnOpenRanking = document.getElementById("btn-open-ranking");
    const elBtnNewGame = document.getElementById("btn-new-game");
    const elBtnResetDeck = document.getElementById("btn-reset-deck");
    const elPerfilCard = document.getElementById("perfil-card");
    const elCardHeader = document.getElementById("card-header");
    const elCardCategory = document.getElementById("card-category");
    const elCardId = document.getElementById("card-id");
    const elCardValue = document.getElementById("card-value");
    const elMysteryBox = document.getElementById("mystery-box");
    const elMysteryQmark = document.getElementById("mystery-qmark");
    const elMysteryLabel = document.getElementById("mystery-label");
    const elDicaZero = document.getElementById("dica-zero");
    const elDicaZeroText = document.getElementById("dica-zero-text");
    const elTurnBanner = document.getElementById("turn-banner");
    const elFeedbackBanner = document.getElementById("feedback-banner");
    const elActionButtons = document.getElementById("action-buttons");
    const elBtnPassar = document.getElementById("btn-passar");
    const elBtnChutar = document.getElementById("btn-chutar");
    const elNextButtons = document.getElementById("next-buttons");
    const elBtnProximo = document.getElementById("btn-proximo");
    const elBtnVerTodas = document.getElementById("btn-ver-todas");
    const elSecondaryActions = document.getElementById("secondary-actions");
    const elBtnDesistir = document.getElementById("btn-desistir");
    const elCluesList = document.getElementById("clues-list");

    // Elementos da DOM — Modais
    const elRankingModal = document.getElementById("ranking-modal");
    const elRankingModalList = document.getElementById("ranking-modal-list");
    const elBtnCloseRanking = document.getElementById("btn-close-ranking");
    const elBtnCloseRankingX = document.getElementById("btn-close-ranking-x");
    const elGuessModal = document.getElementById("guess-modal");
    const elModalTitle = document.getElementById("modal-title");
    const elGuessForm = document.getElementById("guess-form");
    const elGuessInput = document.getElementById("guess-input");
    const elModalCategoryHint = document.getElementById("modal-category-hint");
    const elBtnCancelGuess = document.getElementById("btn-cancel-guess");

    // Elementos da DOM — Tela de Vitória
    const elVictoryChampionName = document.getElementById("victory-champion-name");
    const elVictorySummary = document.getElementById("victory-summary");
    const elVictoryRankingList = document.getElementById("victory-ranking-list");
    const elBtnPlayAgainSame = document.getElementById("btn-play-again-same");
    const elBtnPlayAgainNew = document.getElementById("btn-play-again-new");

    // ---------- Trilha Sonora (pasta songs/) ----------
    const audioPlayer = new Audio();
    audioPlayer.volume = VOLUME_MUSICA;
    audioPlayer.preload = "auto";

    let filaMusicas = [];
    let musicasTocadas = 0;
    let musicaAtual = null;
    let trilhaIniciada = false;
    let trilhaEncerrada = false;

    function atualizarBotaoMusica() {
        if (!elBtnToggleMusic) return;
        if (trilhaEncerrada) {
            elBtnToggleMusic.textContent = t("btnMusicEnded");
            elBtnToggleMusic.title = t("musicEndedTitle");
            if (elBtnNextMusic) {
                elBtnNextMusic.disabled = true;
                elBtnNextMusic.title = t("musicSkipEndedTitle");
            }
            return;
        }
        if (elBtnNextMusic) {
            elBtnNextMusic.disabled = false;
            elBtnNextMusic.title = filaMusicas.length > 0
                ? t("musicSkipRemainTitle", { count: filaMusicas.length })
                : t("musicSkipLastTitle");
        }
        const nomeLimpo = musicaAtual ? musicaAtual.replace(/\.[^.]+$/, "") : t("musicNone");
        const progresso = PLAYLIST_SONGS.length > 0 ? ` (${musicasTocadas}/${PLAYLIST_SONGS.length})` : "";
        if (audioPlayer.muted) {
            elBtnToggleMusic.textContent = t("btnMusicMuted");
            elBtnToggleMusic.title = t("musicMutedTitle", { progress: progresso, name: nomeLimpo });
        } else {
            elBtnToggleMusic.textContent = t("btnMusicOn");
            elBtnToggleMusic.title = t("musicPlayingTitle", { progress: progresso, name: nomeLimpo });
        }
    }

    function tocarProximaMusica() {
        if (filaMusicas.length === 0) {
            trilhaEncerrada = true;
            musicaAtual = null;
            audioPlayer.pause();
            audioPlayer.removeAttribute("src");
            audioPlayer.load();
            atualizarBotaoMusica();
            return;
        }

        musicaAtual = filaMusicas.pop();
        musicasTocadas += 1;
        audioPlayer.src = `songs/${encodeURIComponent(musicaAtual)}`;
        audioPlayer.volume = VOLUME_MUSICA;
        atualizarBotaoMusica();

        const promessa = audioPlayer.play();
        if (promessa && typeof promessa.catch === "function") {
            promessa.catch(() => {
                atualizarBotaoMusica();
            });
        }
    }

    function iniciarTrilhaSonora(reiniciar) {
        if (PLAYLIST_SONGS.length === 0) return;
        if (trilhaIniciada && !reiniciar) return;
        trilhaIniciada = true;
        trilhaEncerrada = false;
        musicasTocadas = 0;
        filaMusicas = shuffle(PLAYLIST_SONGS);
        audioPlayer.volume = VOLUME_MUSICA;
        tocarProximaMusica();
    }

    audioPlayer.addEventListener("ended", () => {
        if (!trilhaEncerrada) {
            tocarProximaMusica();
        }
    });

    audioPlayer.addEventListener("error", () => {
        if (trilhaIniciada && !trilhaEncerrada) {
            tocarProximaMusica();
        }
    });

    // ---------- Persistência local ----------
    function salvarEstado() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch (_) { }
    }

    function carregarEstadoSalvo() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== "object") return null;
            return parsed;
        } catch (_) {
            return null;
        }
    }

    // ---------- Utilitários de Jogadores e Ranking ----------
    function jogadorAtual() {
        if (!state.jogadores.length) return null;
        const idx = ((state.indiceJogadorAtual % state.jogadores.length) + state.jogadores.length) % state.jogadores.length;
        state.indiceJogadorAtual = idx;
        return state.jogadores[idx];
    }

    function avancarJogador() {
        if (state.jogadores.length <= 1) return;
        state.indiceJogadorAtual = (state.indiceJogadorAtual + 1) % state.jogadores.length;
        salvarEstado();
    }

    function obterRankingOrdenado() {
        return state.jogadores
            .map((j, idx) => ({ ...j, ordemIndex: idx }))
            .sort((a, b) => {
                if (b.pontos !== a.pontos) return b.pontos - a.pontos;
                if (b.acertos !== a.acertos) return b.acertos - a.acertos;
                if (a.erros !== b.erros) return a.erros - b.erros;
                return a.ordemIndex - b.ordemIndex;
            });
    }

    function medalhaPosicao(pos) {
        if (pos === 1) return "🥇";
        if (pos === 2) return "🥈";
        if (pos === 3) return "🥉";
        return formatarOrdinal(pos);
    }

    // ---------- Navegação entre Telas ----------
    function mostrarTela(nomeTela) {
        telaAtual = nomeTela;
        elSetupScreen.classList.toggle("hidden", nomeTela !== "setup");
        elGameScreen.classList.toggle("hidden", nomeTela !== "game");
        elVictoryScreen.classList.toggle("hidden", nomeTela !== "victory");
    }

    // ---------- Fluxo da Tela 1: Setup de Jogadores ----------
    function atualizarBannerRetomar() {
        const salvo = carregarEstadoSalvo();
        if (
            salvo &&
            salvo.partidaIniciada &&
            !salvo.partidaFinalizada &&
            Array.isArray(salvo.jogadores) &&
            salvo.jogadores.length > 0
        ) {
            const lider = salvo.jogadores
                .slice()
                .sort((a, b) => b.pontos - a.pontos)[0];
            const listaNomes = salvo.jogadores.map((j) => j.nome).join(", ");
            elResumeSummary.textContent = t("resumeSummary", {
                names: listaNomes,
                leader: lider.nome,
                points: lider.pontos
            });
            elResumeBox.classList.remove("hidden");
        } else {
            elResumeBox.classList.add("hidden");
        }
    }

    function renderizarCamposNomes(qtd, nomesIniciais) {
        const existentes = nomesIniciais || Array.from(
            elPlayerNamesList.querySelectorAll(".player-name-input")
        ).map((inp) => inp.value);

        const n = Math.max(MIN_JOGADORES, Math.min(MAX_JOGADORES, Number(qtd) || 2));
        elPlayerCountInput.value = String(n);

        elQuickCounts.querySelectorAll(".quick-count-btn").forEach((btn) => {
            btn.classList.toggle("active", Number(btn.dataset.count) === n);
        });

        elPlayerNamesList.innerHTML = "";
        for (let i = 0; i < n; i++) {
            const wrap = document.createElement("div");
            wrap.className = "player-field";

            const label = document.createElement("label");
            label.htmlFor = `player-name-${i}`;
            label.textContent = t("playerFieldLabel", { n: i + 1 });

            const input = document.createElement("input");
            input.type = "text";
            input.id = `player-name-${i}`;
            input.className = "player-name-input";
            input.maxLength = 24;
            input.required = true;
            input.placeholder = t("playerFieldPlaceholder", { n: i + 1 });
            input.value = existentes[i] || "";

            wrap.appendChild(label);
            wrap.appendChild(input);
            elPlayerNamesList.appendChild(wrap);
        }
    }

    function mostrarErroSetup(msg) {
        if (!msg) {
            elSetupError.classList.add("hidden");
            elSetupError.textContent = "";
        } else {
            elSetupError.textContent = msg;
            elSetupError.classList.remove("hidden");
        }
    }

    function renderizarOrdemSorteada() {
        elDrawnOrderList.innerHTML = "";
        ordemSorteadaTemp.forEach((nome, idx) => {
            const li = document.createElement("li");
            li.className = `drawn-order-item${idx === 0 ? " is-first" : ""}`;

            const left = document.createElement("div");
            left.className = "drawn-order-left";

            const posBadge = document.createElement("span");
            posBadge.className = "drawn-pos-badge";
            posBadge.textContent = formatarOrdinal(idx + 1);

            const nameSpan = document.createElement("span");
            nameSpan.textContent = nome;

            left.appendChild(posBadge);
            left.appendChild(nameSpan);
            li.appendChild(left);

            if (idx === 0) {
                const tag = document.createElement("span");
                tag.className = "drawn-first-tag";
                tag.textContent = t("drawnFirstTag");
                li.appendChild(tag);
            }

            elDrawnOrderList.appendChild(li);
        });
    }

    function sortearOrdemParaNomes(nomes) {
        nomesPendentes = nomes.slice();
        ordemSorteadaTemp = shuffle(nomesPendentes);
        elSetupFormPanel.classList.add("hidden");
        elOrderRevealPanel.classList.remove("hidden");
        renderizarOrdemSorteada();
    }

    function iniciarPartidaComOrdem(ordemNomes, manterBaralhoJogado) {
        const played = manterBaralhoJogado ? state.playedIds.slice() : [];
        state.jogadores = ordemNomes.map((nome) => ({
            nome,
            pontos: 0,
            acertos: 0,
            erros: 0
        }));
        state.indiceJogadorAtual = 0;
        state.partidaIniciada = true;
        state.partidaFinalizada = false;
        state.vencedorNome = "";
        state.vencedorPontos = 0;
        state.ultimaRespostaVencedora = "";
        state.ultimaRespostaVencedoraId = "";
        state.playedIds = played;
        salvarEstado();

        sincronizarBotoesCategoria();
        montarFilaBaralho();
        mostrarTela("game");
        carregarProximoCard();
        iniciarTrilhaSonora(true);
    }

    function abrirTelaSetup(preencherNomesExistentes) {
        fecharModalRanking();
        fecharModalChute();
        mostrarErroSetup("");
        elOrderRevealPanel.classList.add("hidden");
        elSetupFormPanel.classList.remove("hidden");

        atualizarBannerRetomar();

        if (preencherNomesExistentes && state.jogadores.length > 0) {
            renderizarCamposNomes(
                state.jogadores.length,
                state.jogadores.map((j) => j.nome)
            );
        } else {
            const qtdAtual = Number(elPlayerCountInput.value) || 2;
            renderizarCamposNomes(qtdAtual);
        }

        mostrarTela("setup");
    }

    // ---------- Baralho e Categorias ----------
    function cartasDaCategoria(cat) {
        if (cat === "Todas") return ALL_CARDS;
        return ALL_CARDS.filter((c) => c.categoria === cat);
    }

    function montarFilaBaralho() {
        const pool = cartasDaCategoria(state.categoriaAtiva);
        const playedSet = new Set(state.playedIds);
        let restantes = pool.filter((c) => !playedSet.has(c.id));
        if (restantes.length === 0) {
            const idsPool = new Set(pool.map((c) => c.id));
            state.playedIds = state.playedIds.filter((id) => !idsPool.has(id));
            salvarEstado();
            restantes = pool;
        }
        filaBaralho = shuffle(restantes);
    }

    function atualizarTextosBotoesCategoria() {
        document.querySelectorAll(".filter-btn").forEach((b) => {
            const cat = b.dataset.cat;
            if (cat === "Todas") {
                b.textContent = t("catAll", { count: ALL_CARDS.length });
            } else if (cat) {
                b.textContent = nomeCategoria(cat, false);
            }
        });
    }

    function sincronizarBotoesCategoria() {
        const categoriasValidas = new Set(["Todas", ...ALL_CARDS.map((c) => c.categoria)]);
        if (!categoriasValidas.has(state.categoriaAtiva)) {
            state.categoriaAtiva = "Todas";
        }
        atualizarTextosBotoesCategoria();
        document.querySelectorAll(".filter-btn").forEach((b) => {
            b.classList.toggle("active", b.dataset.cat === state.categoriaAtiva);
        });
    }

    function proximaFraseDeErro() {
        if (filaFrasesErro.length === 0) {
            filaFrasesErro = shuffle(obterMensagensErro());
        }
        return filaFrasesErro.pop();
    }

    function classeCorCategoria(categoria) {
        switch (categoria) {
            case "Pessoa": return "cat-pessoa";
            case "Lugar": return "cat-lugar";
            case "Animal": return "cat-animal";
            case "Objeto": return "cat-objeto";
            case "Filmes e Séries": return "cat-filmes";
            case "Eventos Históricos": return "cat-eventos";
            case "Especial": return "cat-especial";
            default: return "cat-pessoa";
        }
    }

    // ---------- Placar e Faixa de Ordem ----------
    function renderizarBarraOrdem() {
        elTurnOrderBar.innerHTML = "";
        const lbl = document.createElement("span");
        lbl.className = "turn-order-label";
        lbl.textContent = t("turnOrderLabel");
        elTurnOrderBar.appendChild(lbl);

        state.jogadores.forEach((jog, idx) => {
            const chip = document.createElement("span");
            chip.className = `player-chip${idx === state.indiceJogadorAtual ? " is-active" : ""}`;

            const ord = document.createElement("span");
            ord.className = "player-chip-order";
            ord.textContent = formatarOrdinal(idx + 1);

            const nm = document.createElement("span");
            nm.textContent = idx === state.indiceJogadorAtual ? `▶ ${jog.nome}` : jog.nome;

            const pts = document.createElement("span");
            pts.className = "player-chip-pts";
            pts.textContent = `${jog.pontos} pts`;

            chip.appendChild(ord);
            chip.appendChild(nm);
            chip.appendChild(pts);
            elTurnOrderBar.appendChild(chip);
        });
    }

    function atualizarPlacar() {
        const pool = cartasDaCategoria(state.categoriaAtiva);
        const idsPool = new Set(pool.map((c) => c.id));
        const jogadasNaCat = state.playedIds.filter((id) => idsPool.has(id)).length;
        const atual = jogadorAtual();

        elCurrentPlayerName.textContent = atual ? atual.nome : "—";
        elScorePts.textContent = atual ? `${atual.pontos} / ${META_PONTOS}` : `0 / ${META_PONTOS}`;
        elScoreHits.textContent = atual ? String(atual.acertos) : "0";
        elScoreMisses.textContent = atual ? String(atual.erros) : "0";
        elDeckProgress.textContent = `${jogadasNaCat} / ${pool.length}`;
        renderizarBarraOrdem();
    }

    function atualizarValorCarta() {
        const abertas = dicasAbertas.size;
        const pontosPotenciais = abertas === 0 ? 10 : Math.max(1, 11 - abertas);
        elCardValue.textContent = pontosPotenciais === 1
            ? t("cardValueSingle")
            : t("cardValuePlural", { pts: pontosPotenciais });
    }

    function obterTemaEspecialAtual() {
        if (!cardAtual || cardAtual.categoria !== "Especial") return null;
        const cardExib = obterCardNoIdioma(cardAtual);
        const listaTemas = Array.isArray(cardExib.temas) && cardExib.temas.length > 0
            ? cardExib.temas
            : (cardExib.dica0 ? [cardExib.dica0] : [t("dicaZeroFallback")]);
        const idx = temaEspecialIndex % listaTemas.length;
        return listaTemas[idx];
    }

    function renderizarBannerTurno() {
        if (!estadoBannerAtual) return;
        const b = estadoBannerAtual;
        if (b.tipo === "chooseFirst") {
            elTurnBanner.innerHTML = t("bannerChooseFirstHtml", {
                player: escapeHtml(b.player || t("defaultPlayerName"))
            });
        } else if (b.tipo === "revealedMore") {
            elTurnBanner.innerHTML = t("bannerRevealedMoreHtml", {
                player: escapeHtml(b.player || t("defaultPlayerName")),
                clue: b.clue
            });
            elBtnPassar.textContent = t("btnPass");
        } else if (b.tipo === "revealedLast") {
            elTurnBanner.innerHTML = t("bannerRevealedLastHtml", {
                player: escapeHtml(b.player || t("defaultPlayerName"))
            });
            elBtnPassar.textContent = t("btnPassReveal");
        } else if (b.tipo === "nextClue") {
            elTurnBanner.innerHTML = t("bannerNextClueHtml", {
                player: escapeHtml(b.player || t("defaultPlayerName")),
                left: b.left
            });
        } else if (b.tipo === "wrongMore") {
            elTurnBanner.innerHTML = t("bannerAfterWrongMoreHtml", {
                player: escapeHtml(b.player || t("defaultPlayerName")),
                left: b.left
            });
        } else if (b.tipo === "wrongLast") {
            elTurnBanner.innerHTML = t("bannerAfterWrongLastHtml", {
                player: escapeHtml(b.player || t("defaultPlayerName"))
            });
            elBtnPassar.textContent = t("btnPassReveal");
        } else if (b.tipo === "roundEnded") {
            elTurnBanner.innerHTML = b.player
                ? t("bannerRoundEndedWithNextHtml", { player: escapeHtml(b.player) })
                : t("bannerRoundEndedNoNextHtml");
        } else if (b.tipo === "emptyCategory") {
            elTurnBanner.textContent = t("noCardsCategory");
        } else if (b.tipo === "noCardsLoaded") {
            elTurnBanner.textContent = t("errNoCardsLoaded");
        }
    }

    function mostrarFeedback(texto, tipo, meta) {
        estadoFeedbackAtual = meta ? { ...meta, tipo } : { texto, tipo };
        elFeedbackBanner.textContent = texto;
        elFeedbackBanner.className = `feedback-banner is-${tipo}`;
    }

    function renderizarFeedbackAtual() {
        if (!estadoFeedbackAtual) return;
        const f = estadoFeedbackAtual;
        let texto = f.texto || "";
        if (f.kind === "outOfClues") {
            texto = t("fbOutOfClues");
        } else if (f.kind === "passedTurn") {
            texto = t("fbPassedTurn", { from: f.from, to: f.to });
        } else if (f.kind === "hit") {
            texto = t("fbHit", {
                player: f.player,
                clues: f.clues,
                clueWord: f.clues === 1 ? t("wordClueSingle") : t("wordCluePlural"),
                gained: f.gained,
                ptWord: f.gained === 1 ? t("wordPtSingle") : t("wordPtPlural"),
                total: f.total
            });
        } else if (f.kind === "giveUp") {
            const cardExib = obterCardNoIdioma(cardAtual);
            const resp = cardExib ? cardExib.resposta : f.answer;
            texto = f.player
                ? t("fbGiveUpNamed", { player: f.player, answer: resp })
                : t("fbGiveUpGeneric", { answer: resp });
        }
        elFeedbackBanner.textContent = texto;
        elFeedbackBanner.className = `feedback-banner is-${f.tipo}`;
    }

    function limparFeedback() {
        estadoFeedbackAtual = null;
        elFeedbackBanner.className = "feedback-banner hidden";
        elFeedbackBanner.textContent = "";
    }

    // ---------- Modal de Ranking (Durante o Jogo) ----------
    function renderizarListaRankingModal() {
        const ranking = obterRankingOrdenado();
        const maiorPontuacao = ranking.length > 0 ? ranking[0].pontos : 0;

        elRankingModalList.innerHTML = "";
        ranking.forEach((jog, idx) => {
            const pos = idx + 1;
            const ehLider = pos === 1 && maiorPontuacao > 0;
            const ehVez = jog.ordemIndex === state.indiceJogadorAtual;
            const pct = Math.min(100, Math.round((jog.pontos / META_PONTOS) * 100));

            const li = document.createElement("li");
            li.className = `ranking-row${ehLider ? " is-leader" : ""}`;

            const top = document.createElement("div");
            top.className = "ranking-row-top";

            const left = document.createElement("div");
            left.className = "ranking-row-left";

            const medal = document.createElement("span");
            medal.className = "ranking-medal";
            medal.textContent = medalhaPosicao(pos);

            const name = document.createElement("span");
            name.className = "ranking-name";
            name.textContent = jog.nome;

            left.appendChild(medal);
            left.appendChild(name);

            if (ehLider) {
                const tagLider = document.createElement("span");
                tagLider.className = "ranking-tag ranking-tag-leader";
                tagLider.textContent = t("tagLeader");
                left.appendChild(tagLider);
            }

            if (ehVez && !state.partidaFinalizada) {
                const tagVez = document.createElement("span");
                tagVez.className = "ranking-tag ranking-tag-turn";
                tagVez.textContent = t("tagTurn");
                left.appendChild(tagVez);
            }

            const pts = document.createElement("span");
            pts.className = "ranking-pts";
            pts.textContent = t("rankingPtsOf", { pts: jog.pontos, goal: META_PONTOS });

            top.appendChild(left);
            top.appendChild(pts);

            const track = document.createElement("div");
            track.className = "ranking-progress-track";
            const fill = document.createElement("div");
            fill.className = "ranking-progress-fill";
            fill.style.width = `${pct}%`;
            track.appendChild(fill);

            const sub = document.createElement("div");
            sub.className = "ranking-stats-sub";
            sub.textContent = t("rankingStatsSub", {
                hits: jog.acertos,
                misses: jog.erros,
                ord: formatarOrdinal(jog.ordemIndex + 1)
            });

            li.appendChild(top);
            li.appendChild(track);
            li.appendChild(sub);
            elRankingModalList.appendChild(li);
        });
    }

    function abrirModalRanking() {
        renderizarListaRankingModal();
        elRankingModal.classList.remove("hidden");
    }

    function fecharModalRanking() {
        elRankingModal.classList.add("hidden");
    }

    // ---------- Tela 3: Vitória / Ranking Final (100+ Pontos) ----------
    function renderizarTelaVitoriaConteudo() {
        const ranking = obterRankingOrdenado();
        const campeao = ranking[0];

        elVictoryChampionName.textContent = campeao ? campeao.nome : state.vencedorNome;
        let respostaExib = state.ultimaRespostaVencedora;
        if (state.ultimaRespostaVencedoraId && PT_CARDS_BY_ID.has(state.ultimaRespostaVencedoraId)) {
            const cExib = obterCardNoIdioma(PT_CARDS_BY_ID.get(state.ultimaRespostaVencedoraId));
            if (cExib && cExib.resposta) respostaExib = cExib.resposta;
        }
        const respostaInfo = respostaExib
            ? t("victoryLastAnswer", { answer: respostaExib })
            : "";
        elVictorySummary.textContent = t("victorySummary", {
            name: campeao ? campeao.nome : state.vencedorNome,
            goal: META_PONTOS,
            pts: campeao ? campeao.pontos : state.vencedorPontos,
            lastAnswer: respostaInfo
        });

        elVictoryRankingList.innerHTML = "";
        ranking.forEach((jog, idx) => {
            const pos = idx + 1;
            const li = document.createElement("li");
            li.className = `victory-rank-item${pos === 1 ? " is-winner" : ""}`;

            const left = document.createElement("div");
            left.className = "victory-rank-left";

            const posEl = document.createElement("span");
            posEl.className = "victory-rank-pos";
            posEl.textContent = medalhaPosicao(pos);

            const infoWrap = document.createElement("div");
            const nameEl = document.createElement("div");
            nameEl.className = "victory-rank-name";
            nameEl.textContent = pos === 1 ? `${jog.nome} 👑` : jog.nome;

            const metaEl = document.createElement("div");
            metaEl.className = "victory-rank-meta";
            metaEl.textContent = t("victoryRankMeta", { hits: jog.acertos, misses: jog.erros });

            infoWrap.appendChild(nameEl);
            infoWrap.appendChild(metaEl);

            left.appendChild(posEl);
            left.appendChild(infoWrap);

            const ptsEl = document.createElement("div");
            ptsEl.className = "victory-rank-pts";
            ptsEl.textContent = `${jog.pontos} pts`;

            li.appendChild(left);
            li.appendChild(ptsEl);
            elVictoryRankingList.appendChild(li);
        });
    }

    function mostrarTelaVitoria() {
        renderizarTelaVitoriaConteudo();
        fecharModalRanking();
        fecharModalChute();
        mostrarTela("victory");
        dispararConfete(true);
    }

    // ---------- Fluxo Principal do Card ----------
    function renderizarCabecalhoECaixaCard() {
        if (!cardAtual) return;
        const cardExib = obterCardNoIdioma(cardAtual);

        if (cardAtual.categoria === "Especial") {
            const temaAtual = obterTemaEspecialAtual();
            elDicaZeroText.textContent = temaAtual;
            elDicaZero.classList.remove("hidden");
            elCardCategory.textContent = `★ ${String(temaAtual).toUpperCase()}`;
        } else {
            elDicaZero.classList.add("hidden");
            const catTraduzida = nomeCategoria(cardAtual.categoria, true).toUpperCase();
            elCardCategory.textContent = t("cardCategoryPrefix", { cat: catTraduzida });
        }

        elCardHeader.className = `card-header ${classeCorCategoria(cardAtual.categoria)}`;
        elCardId.textContent = cardAtual.id;

        if (fase === "encerrado") {
            elMysteryBox.className = `mystery-box ${venceuUltimaRodada ? "revealed-win" : "revealed-lose"}`;
            elMysteryQmark.textContent = cardExib.resposta;
            elMysteryLabel.textContent = venceuUltimaRodada ? t("mysteryLabelWin") : t("mysteryLabelLose");
        } else {
            elMysteryBox.className = "mystery-box";
            elMysteryQmark.textContent = "?";
            elMysteryLabel.textContent = t("mysteryLabelDefault");
        }

        atualizarValorCarta();
    }

    function carregarProximoCard() {
        if (filaBaralho.length === 0) {
            montarFilaBaralho();
        }
        if (filaBaralho.length === 0) {
            estadoBannerAtual = { tipo: "emptyCategory" };
            renderizarBannerTurno();
            return;
        }
        cardAtual = filaBaralho.pop();
        dicasAbertas = new Set();
        ultimaDicaAberta = null;
        fase = "escolher";
        venceuUltimaRodada = false;

        // Reanima o card suavemente
        elPerfilCard.style.animation = "none";
        void elPerfilCard.offsetWidth;
        elPerfilCard.style.animation = "";

        // Sorteia o índice do tema da Dica 0 para a categoria Especial
        if (cardAtual.categoria === "Especial") {
            const qtdTemas = Array.isArray(cardAtual.temas) && cardAtual.temas.length > 0
                ? cardAtual.temas.length
                : 1;
            temaEspecialIndex = Math.floor(Math.random() * qtdTemas);
        } else {
            temaEspecialIndex = 0;
        }

        limparFeedback();
        elActionButtons.classList.add("hidden");
        elNextButtons.classList.add("hidden");
        elSecondaryActions.classList.remove("hidden");
        elBtnVerTodas.classList.remove("hidden");

        const atual = jogadorAtual();
        estadoBannerAtual = {
            tipo: "chooseFirst",
            player: atual ? atual.nome : t("defaultPlayerName")
        };

        renderizarCabecalhoECaixaCard();
        renderizarBannerTurno();
        atualizarPlacar();
        renderizarFaixas();
    }

    // Renderiza as 10 faixas coloridas numeradas de 1 a 10
    function renderizarFaixas() {
        if (!cardAtual) return;
        const cardExib = obterCardNoIdioma(cardAtual);
        elCluesList.innerHTML = "";
        const bloqueado = fase !== "escolher";
        for (let i = 0; i < 10; i++) {
            const numero = i + 1;
            const aberta = dicasAbertas.has(i);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `clue-strip strip-${numero}`;
            if (aberta) btn.classList.add("revealed");
            if (ultimaDicaAberta === i && fase === "decidir") btn.classList.add("just-revealed");
            if (bloqueado && !aberta) btn.classList.add("locked-wait");
            btn.disabled = aberta || bloqueado;
            btn.dataset.index = String(i);

            const badge = document.createElement("span");
            badge.className = "clue-num";
            badge.textContent = String(numero);

            const content = document.createElement("span");
            content.className = "clue-content";
            if (aberta) {
                content.textContent = cardExib.dicas[i];
            } else {
                content.classList.add("clue-placeholder");
                content.textContent =
                    fase === "decidir"
                        ? t("cluePlaceholderWait", { n: numero })
                        : t("cluePlaceholderClick", { n: numero });
            }

            btn.appendChild(badge);
            btn.appendChild(content);
            if (!aberta && !bloqueado) {
                btn.addEventListener("click", () => aoEscolherDica(i));
            }
            elCluesList.appendChild(btn);
        }
    }

    function aoEscolherDica(indice) {
        if (fase !== "escolher" || dicasAbertas.has(indice)) return;
        dicasAbertas.add(indice);
        ultimaDicaAberta = indice;
        fase = "decidir";
        limparFeedback();
        atualizarValorCarta();

        const atual = jogadorAtual();
        const nomeJog = atual ? atual.nome : t("defaultPlayerName");
        const restantes = 10 - dicasAbertas.size;

        if (restantes > 0) {
            estadoBannerAtual = { tipo: "revealedMore", player: nomeJog, clue: indice + 1 };
        } else {
            estadoBannerAtual = { tipo: "revealedLast", player: nomeJog };
        }
        renderizarBannerTurno();

        elActionButtons.classList.remove("hidden");
        renderizarFaixas();
    }

    function aoClicarPassar() {
        if (fase !== "decidir") return;
        const quemPassou = jogadorAtual();

        if (dicasAbertas.size >= 10) {
            avancarJogador();
            encerrarRodada(false, t("fbOutOfClues"), { kind: "outOfClues" });
            return;
        }

        avancarJogador();
        const prox = jogadorAtual();
        fase = "escolher";
        elActionButtons.classList.add("hidden");

        if (state.jogadores.length > 1 && quemPassou && prox) {
            mostrarFeedback(
                t("fbPassedTurn", { from: quemPassou.nome, to: prox.nome }),
                "info",
                { kind: "passedTurn", from: quemPassou.nome, to: prox.nome }
            );
        }
        estadoBannerAtual = {
            tipo: "nextClue",
            player: prox ? prox.nome : t("defaultPlayerName"),
            left: 10 - dicasAbertas.size
        };
        renderizarBannerTurno();
        atualizarPlacar();
        renderizarFaixas();
    }

    function atualizarTextosModalChute() {
        if (!cardAtual) return;
        const atual = jogadorAtual();
        elModalTitle.textContent = atual
            ? t("guessModalTitlePlayer", { player: atual.nome })
            : t("guessModalTitleDefault");
        elModalCategoryHint.textContent =
            cardAtual.categoria === "Especial"
                ? t("guessHintDica0", { theme: obterTemaEspecialAtual() })
                : t("guessHintCategory", { cat: nomeCategoria(cardAtual.categoria, true) });
    }

    function abrirModalChute() {
        if (fase !== "decidir" && !(fase === "escolher" && dicasAbertas.size > 0)) return;
        atualizarTextosModalChute();
        elGuessInput.value = "";
        elGuessModal.classList.remove("hidden");
        setTimeout(() => elGuessInput.focus(), 40);
    }

    function fecharModalChute() {
        elGuessModal.classList.add("hidden");
    }

    function aoConfirmarChute(ev) {
        ev.preventDefault();
        const chute = elGuessInput.value.trim();
        if (!chute) return;
        fecharModalChute();

        const atual = jogadorAtual();
        if (!atual) return;

        const acertou = verificarResposta(chute, cardAtual);
        if (acertou) {
            const ganhos = Math.max(1, 11 - dicasAbertas.size);
            atual.pontos += ganhos;
            atual.acertos += 1;
            marcarCartaComoJogada(cardAtual.id);

            if (atual.pontos >= META_PONTOS) {
                state.partidaFinalizada = true;
                state.vencedorNome = atual.nome;
                state.vencedorPontos = atual.pontos;
                state.ultimaRespostaVencedora = obterCardNoIdioma(cardAtual).resposta;
                state.ultimaRespostaVencedoraId = cardAtual.id;
                salvarEstado();
                mostrarTelaVitoria();
                return;
            }

            avancarJogador();
            const qtdDicas = dicasAbertas.size;
            const msgAcerto = t("fbHit", {
                player: atual.nome,
                clues: qtdDicas,
                clueWord: qtdDicas === 1 ? t("wordClueSingle") : t("wordCluePlural"),
                gained: ganhos,
                ptWord: ganhos === 1 ? t("wordPtSingle") : t("wordPtPlural"),
                total: atual.pontos
            });
            encerrarRodada(true, msgAcerto, {
                kind: "hit",
                player: atual.nome,
                clues: qtdDicas,
                gained: ganhos,
                total: atual.pontos
            });
            dispararConfete(false);
        } else {
            atual.erros += 1;
            const msgHumor = proximaFraseDeErro();

            avancarJogador();
            const prox = jogadorAtual();
            salvarEstado();
            atualizarPlacar();

            mostrarFeedback(t("fbMiss", { player: atual.nome, msg: msgHumor }), "error");

            if (dicasAbertas.size >= 10) {
                fase = "decidir";
                elActionButtons.classList.remove("hidden");
                estadoBannerAtual = {
                    tipo: "wrongLast",
                    player: prox ? prox.nome : t("defaultPlayerName")
                };
            } else {
                fase = "escolher";
                elActionButtons.classList.add("hidden");
                estadoBannerAtual = {
                    tipo: "wrongMore",
                    player: prox ? prox.nome : t("defaultPlayerName"),
                    left: 10 - dicasAbertas.size
                };
            }
            renderizarBannerTurno();
            renderizarFaixas();
        }
    }

    function marcarCartaComoJogada(id) {
        if (!state.playedIds.includes(id)) {
            state.playedIds.push(id);
        }
        salvarEstado();
    }

    function encerrarRodada(venceu, mensagem, feedbackMeta) {
        fase = "encerrado";
        venceuUltimaRodada = venceu;
        marcarCartaComoJogada(cardAtual.id);
        elActionButtons.classList.add("hidden");
        elSecondaryActions.classList.add("hidden");
        elNextButtons.classList.remove("hidden");

        renderizarCabecalhoECaixaCard();
        mostrarFeedback(mensagem, venceu ? "success" : "info", feedbackMeta);

        const prox = jogadorAtual();
        estadoBannerAtual = {
            tipo: "roundEnded",
            player: prox ? prox.nome : ""
        };
        renderizarBannerTurno();
        atualizarPlacar();
        renderizarFaixas();
    }

    function revelarTodasAsDicas() {
        for (let i = 0; i < 10; i++) dicasAbertas.add(i);
        elBtnVerTodas.classList.add("hidden");
        renderizarFaixas();
    }

    // ---------- Aplicação ao vivo do Idioma ----------
    function aplicarIdioma() {
        document.documentElement.lang = t("htmlLang");
        document.title = t("pageTitle");

        if (elLangOptPt) elLangOptPt.classList.toggle("is-active", currentLang === "pt");
        if (elLangOptEn) elLangOptEn.classList.toggle("is-active", currentLang === "en");

        document.querySelectorAll("[data-i18n]").forEach((el) => {
            el.textContent = t(el.dataset.i18n);
        });
        document.querySelectorAll("[data-i18n-html]").forEach((el) => {
            el.innerHTML = t(el.dataset.i18nHtml);
        });
        document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
            el.placeholder = t(el.dataset.i18nPlaceholder);
        });
        document.querySelectorAll("[data-i18n-title]").forEach((el) => {
            el.title = t(el.dataset.i18nTitle);
        });
        document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
            el.setAttribute("aria-label", t(el.dataset.i18nAria));
        });

        const subtitulo = t("subtitle", { count: ALL_CARDS.length });
        if (elSetupSubtitle) elSetupSubtitle.textContent = subtitulo;
        if (elDeckSubtitle) elDeckSubtitle.textContent = subtitulo;

        atualizarTextosBotoesCategoria();
        atualizarBotaoMusica();

        // Re-renderiza o conteúdo dinâmico da tela atual
        if (telaAtual === "setup") {
            atualizarBannerRetomar();
            const valoresDigitados = Array.from(
                elPlayerNamesList.querySelectorAll(".player-name-input")
            ).map((inp) => inp.value);
            if (valoresDigitados.length > 0) {
                renderizarCamposNomes(valoresDigitados.length, valoresDigitados);
            }
            if (!elOrderRevealPanel.classList.contains("hidden")) {
                renderizarOrdemSorteada();
            }
        } else if (telaAtual === "game") {
            atualizarPlacar();
            if (cardAtual) {
                renderizarCabecalhoECaixaCard();
                renderizarBannerTurno();
                renderizarFeedbackAtual();
                renderizarFaixas();
            }
        } else if (telaAtual === "victory") {
            renderizarTelaVitoriaConteudo();
        }

        // Atualiza modais se estiverem abertos
        if (!elRankingModal.classList.contains("hidden")) {
            renderizarListaRankingModal();
        }
        if (!elGuessModal.classList.contains("hidden")) {
            atualizarTextosModalChute();
        }
    }

    function alternarIdioma() {
        currentLang = currentLang === "pt" ? "en" : "pt";
        salvarIdioma(currentLang);
        filaFrasesErro = shuffle(obterMensagensErro());
        aplicarIdioma();
    }

    // ---------- Confete para comemorar acerto e vitória ----------
    function dispararConfete(intenso) {
        const canvas = document.getElementById("confetti-canvas");
        const ctx = canvas.getContext("2d");
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        const cores = ["#ffd166", "#22c55e", "#ef4444", "#3b82f6", "#a855f7", "#ec4899", "#14b8a6"];
        const quantidade = intenso ? 180 : 90;
        const maxFrames = intenso ? 200 : 110;
        const particulas = Array.from({ length: quantidade }, () => ({
            x: Math.random() * canvas.width,
            y: -20 - Math.random() * (intenso ? 260 : 120),
            vx: (Math.random() - 0.5) * 7,
            vy: 3 + Math.random() * 5.5,
            size: 6 + Math.random() * 7,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 0.22,
            cor: cores[Math.floor(Math.random() * cores.length)]
        }));
        let frames = 0;
        function animar() {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            particulas.forEach((p) => {
                p.x += p.vx;
                p.y += p.vy;
                p.vy += 0.08;
                p.rot += p.vrot;
                ctx.save();
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rot);
                ctx.fillStyle = p.cor;
                ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
                ctx.restore();
            });
            frames++;
            if (frames < maxFrames) {
                requestAnimationFrame(animar);
            } else {
                ctx.clearRect(0, 0, canvas.width, canvas.height);
            }
        }
        requestAnimationFrame(animar);
    }

    // ---------- Eventos — Idioma ----------
    if (elBtnToggleLang) {
        elBtnToggleLang.addEventListener("click", alternarIdioma);
    }

    // ---------- Eventos — Tela de Setup ----------
    elBtnCountMinus.addEventListener("click", () => {
        const atual = Number(elPlayerCountInput.value) || 2;
        renderizarCamposNomes(Math.max(MIN_JOGADORES, atual - 1));
    });

    elBtnCountPlus.addEventListener("click", () => {
        const atual = Number(elPlayerCountInput.value) || 2;
        renderizarCamposNomes(Math.min(MAX_JOGADORES, atual + 1));
    });

    elPlayerCountInput.addEventListener("change", () => {
        renderizarCamposNomes(elPlayerCountInput.value);
    });

    elQuickCounts.addEventListener("click", (e) => {
        const btn = e.target.closest(".quick-count-btn");
        if (!btn) return;
        renderizarCamposNomes(Number(btn.dataset.count));
    });

    elSetupForm.addEventListener("submit", (e) => {
        e.preventDefault();
        mostrarErroSetup("");
        const inputs = Array.from(elPlayerNamesList.querySelectorAll(".player-name-input"));
        const nomes = inputs.map((inp) => inp.value.trim());

        if (nomes.some((n) => !n)) {
            mostrarErroSetup(t("errEmptyNames"));
            const primeiroVazio = inputs.find((inp) => !inp.value.trim());
            if (primeiroVazio) primeiroVazio.focus();
            return;
        }

        const vistos = new Set();
        for (const n of nomes) {
            const chave = normalizarTexto(n);
            if (vistos.has(chave)) {
                mostrarErroSetup(t("errDuplicateName", { name: n }));
                return;
            }
            vistos.add(chave);
        }

        sortearOrdemParaNomes(nomes);
    });

    elBtnBackSetup.addEventListener("click", () => {
        elOrderRevealPanel.classList.add("hidden");
        elSetupFormPanel.classList.remove("hidden");
    });

    elBtnReshuffleOrder.addEventListener("click", () => {
        ordemSorteadaTemp = shuffle(nomesPendentes);
        renderizarOrdemSorteada();
    });

    elBtnStartMatch.addEventListener("click", () => {
        if (!ordemSorteadaTemp.length) return;
        iniciarPartidaComOrdem(ordemSorteadaTemp, false);
    });

    elBtnResumeGame.addEventListener("click", () => {
        const salvo = carregarEstadoSalvo();
        if (!salvo || !Array.isArray(salvo.jogadores) || !salvo.jogadores.length) return;
        state = {
            categoriaAtiva: salvo.categoriaAtiva || "Todas",
            playedIds: Array.isArray(salvo.playedIds) ? salvo.playedIds : [],
            jogadores: salvo.jogadores.map((j) => ({
                nome: String(j.nome || t("defaultPlayerName")),
                pontos: Number(j.pontos) || 0,
                acertos: Number(j.acertos) || 0,
                erros: Number(j.erros) || 0
            })),
            indiceJogadorAtual: Number(salvo.indiceJogadorAtual) || 0,
            partidaIniciada: true,
            partidaFinalizada: false,
            vencedorNome: "",
            vencedorPontos: 0,
            ultimaRespostaVencedora: "",
            ultimaRespostaVencedoraId: ""
        };
        sincronizarBotoesCategoria();
        montarFilaBaralho();
        mostrarTela("game");
        carregarProximoCard();
        iniciarTrilhaSonora(false);
    });

    // ---------- Eventos — Jogo Principal ----------
    if (elBtnToggleMusic) {
        elBtnToggleMusic.addEventListener("click", () => {
            if (trilhaEncerrada) return;
            audioPlayer.muted = !audioPlayer.muted;
            if (!audioPlayer.muted && audioPlayer.paused && musicaAtual) {
                audioPlayer.volume = VOLUME_MUSICA;
                audioPlayer.play().catch(() => { });
            }
            atualizarBotaoMusica();
        });
    }

    if (elBtnNextMusic) {
        elBtnNextMusic.addEventListener("click", () => {
            if (trilhaEncerrada) return;
            if (!trilhaIniciada) {
                iniciarTrilhaSonora(true);
            } else {
                tocarProximaMusica();
            }
        });
    }
    elBtnPassar.addEventListener("click", aoClicarPassar);
    elBtnChutar.addEventListener("click", abrirModalChute);
    elBtnCancelGuess.addEventListener("click", fecharModalChute);
    elGuessForm.addEventListener("submit", aoConfirmarChute);
    elBtnProximo.addEventListener("click", carregarProximoCard);
    elBtnVerTodas.addEventListener("click", revelarTodasAsDicas);

    elBtnDesistir.addEventListener("click", () => {
        if (fase === "encerrado") return;
        const quemDesistiu = jogadorAtual();
        avancarJogador();
        const resp = obterCardNoIdioma(cardAtual).resposta;
        const msg = quemDesistiu
            ? t("fbGiveUpNamed", { player: quemDesistiu.nome, answer: resp })
            : t("fbGiveUpGeneric", { answer: resp });
        encerrarRodada(false, msg, {
            kind: "giveUp",
            player: quemDesistiu ? quemDesistiu.nome : "",
            answer: resp
        });
    });

    elBtnOpenRanking.addEventListener("click", abrirModalRanking);
    elBtnCloseRanking.addEventListener("click", fecharModalRanking);
    elBtnCloseRankingX.addEventListener("click", fecharModalRanking);

    elRankingModal.addEventListener("click", (e) => {
        if (e.target === elRankingModal) fecharModalRanking();
    });

    elGuessModal.addEventListener("click", (e) => {
        if (e.target === elGuessModal) fecharModalChute();
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            if (!elGuessModal.classList.contains("hidden")) fecharModalChute();
            if (!elRankingModal.classList.contains("hidden")) fecharModalRanking();
        }
    });

    // Filtros de categoria
    elCategoryFilters.addEventListener("click", (e) => {
        const btn = e.target.closest(".filter-btn");
        if (!btn) return;
        const cat = btn.dataset.cat;
        if (cat === state.categoriaAtiva) return;
        state.categoriaAtiva = cat;
        salvarEstado();
        sincronizarBotoesCategoria();
        montarFilaBaralho();
        carregarProximoCard();
    });

    // Nova partida (voltar para cadastro de jogadores)
    elBtnNewGame.addEventListener("click", () => {
        const ok = confirm(t("confirmNewGame"));
        if (!ok) return;
        abrirTelaSetup(true);
    });

    // Reiniciar baralho (mantém jogadores e placar)
    elBtnResetDeck.addEventListener("click", () => {
        const ok = confirm(t("confirmResetDeck", { count: ALL_CARDS.length }));
        if (!ok) return;
        state.playedIds = [];
        salvarEstado();
        montarFilaBaralho();
        carregarProximoCard();
    });

    // ---------- Eventos — Tela Final de Vitória ----------
    elBtnPlayAgainSame.addEventListener("click", () => {
        const nomes = state.jogadores.map((j) => j.nome);
        if (!nomes.length) {
            abrirTelaSetup(false);
            return;
        }
        elResumeBox.classList.add("hidden");
        mostrarTela("setup");
        sortearOrdemParaNomes(nomes);
    });

    elBtnPlayAgainNew.addEventListener("click", () => {
        abrirTelaSetup(true);
    });

    // ---------- Inicialização ----------
    function init() {
        aplicarIdioma();

        if (ALL_CARDS.length === 0) {
            mostrarTela("game");
            estadoBannerAtual = { tipo: "noCardsLoaded" };
            renderizarBannerTurno();
            return;
        }

        abrirTelaSetup(false);
        aplicarIdioma();
    }

    init();
})();
