#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Validador centralizado do projeto PERFIL Universitário (Bilíngue PT / EN).

Executa em um único comando todas as verificações do projeto:
  1. Estrutura de arquivos essenciais e codificação UTF-8
  2. Integridade do index.html, scripts/estilos, IDs de game.js e chaves data-i18n
  3. Validação do dicionário de tradução (dados/i18n.js)
  4. Sintaxe e integridade de game.js (e checagem com Node.js, se disponível)
  5. Integridade de style.css (chaves balanceadas e classes obrigatórias)
  6. Validação completa dos 7 bancos PT (dados/*.js) e 7 bancos EN (dados/en/*.js)
  7. Sincronização entre songs/ e dados/musicas.js
  8. Verificação de tamanho de arquivos e .git para envio ao GitHub
  9. Testes automatizados da comparação bilíngue (PT/EN, sinônimos, Levenshtein e π)

Uso:
    python validar.py
    python validar.py --verbose
    python validar.py --strict
"""

from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
import unicodedata
from collections import Counter, defaultdict
from html.parser import HTMLParser
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
if hasattr(sys.stderr, "reconfigure"):
    try:
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

ROOT = Path(__file__).resolve().parent

BANCOS_ESPERADOS = [
    ("pessoas.js", "pessoas", "Pessoa", "PES-"),
    ("lugares.js", "lugares", "Lugar", "LUG-"),
    ("animais.js", "animais", "Animal", "ANI-"),
    ("objetos.js", "objetos", "Objeto", "OBJ-"),
    ("filmes_series.js", "filmes_series", "Filmes e Séries", "FIL-"),
    ("eventos_historicos.js", "eventos_historicos", "Eventos Históricos", "EVT-"),
    ("especial.js", "especial", "Especial", "ESP-"),
]

EXTENSOES_AUDIO = {".mp3", ".wav", ".ogg", ".m4a"}
GITHUB_HARD_LIMIT_MB = 100.0
GITHUB_WARN_FILE_MB = 50.0
GITHUB_WARN_REPO_MB = 500.0


# =============================================================================
# Relatório estruturado
# =============================================================================

class ValidationReport:
    def __init__(self, verbose: bool = False) -> None:
        self.verbose = verbose
        self.sections: List[Tuple[str, List[Tuple[str, str]]]] = []
        self.current_items: List[Tuple[str, str]] = []
        self.errors = 0
        self.warnings = 0
        self.passes = 0

    def section(self, title: str) -> None:
        self.current_items = []
        self.sections.append((title, self.current_items))

    def ok(self, msg: str) -> None:
        self.passes += 1
        self.current_items.append(("OK", msg))

    def warn(self, msg: str) -> None:
        self.warnings += 1
        self.current_items.append(("WARN", msg))

    def error(self, msg: str) -> None:
        self.errors += 1
        self.current_items.append(("ERRO", msg))

    def info(self, msg: str) -> None:
        self.current_items.append(("INFO", msg))

    def print_report(self) -> None:
        print("=" * 70)
        print("  PERFIL UNIVERSITÁRIO — VALIDAÇÃO CENTRALIZADA (PT / EN)")
        print("=" * 70)
        for title, items in self.sections:
            print(f"\n[{title}]")
            for level, msg in items:
                prefix = {
                    "OK": "  [OK]  ",
                    "WARN": "  [AVISO]",
                    "ERRO": "  [ERRO] ",
                    "INFO": "  [INFO] ",
                }[level]
                print(f"{prefix} {msg}")

        print("\n" + "=" * 70)
        print(
            f"RESUMO: {self.passes} OK | {self.warnings} avisos | {self.errors} erros"
        )
        print("=" * 70)


# =============================================================================
# Utilitários de texto e normalização (espelhando game.js)
# =============================================================================

def normalizar_texto(texto: str) -> str:
    s = str(texto or "").lower()
    s = s.replace("π", " pi ")
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if not (0x0300 <= ord(ch) <= 0x036F))
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    m, n = len(a), len(b)
    if m == 0:
        return n
    if n == 0:
        return m
    prev = list(range(n + 1))
    for i in range(1, m + 1):
        curr = [i] + [0] * n
        ca = a[i - 1]
        for j in range(1, n + 1):
            cost = 0 if ca == b[j - 1] else 1
            curr[j] = min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
        prev = curr
    return prev[n]


# =============================================================================
# Parser de literais JavaScript (sem depender de Node.js)
# =============================================================================

class JSParseError(Exception):
    pass


class JSLiteralParser:
    """Parser simples e rigoroso para arrays/objetos literais JS usados em dados/*.js."""

    def __init__(self, text: str, pos: int = 0) -> None:
        self.text = text
        self.pos = pos
        self.n = len(text)

    def _skip_ws_and_comments(self) -> None:
        while self.pos < self.n:
            ch = self.text[self.pos]
            if ch in " \t\r\n\ufeff":
                self.pos += 1
            elif self.text.startswith("//", self.pos):
                nl = self.text.find("\n", self.pos)
                self.pos = self.n if nl == -1 else nl + 1
            elif self.text.startswith("/*", self.pos):
                end = self.text.find("*/", self.pos + 2)
                if end == -1:
                    raise JSParseError("Comentário de bloco /* não fechado")
                self.pos = end + 2
            else:
                break

    def _peek(self) -> str:
        self._skip_ws_and_comments()
        if self.pos >= self.n:
            return ""
        return self.text[self.pos]

    def parse_value(self) -> Any:
        ch = self._peek()
        if not ch:
            raise JSParseError(f"Fim inesperado na posição {self.pos}")
        if ch == "[":
            return self._parse_array()
        if ch == "{":
            return self._parse_object()
        if ch in ('"', "'"):
            return self._parse_string()
        if ch in "-0123456789":
            return self._parse_number()
        if self.text.startswith("true", self.pos):
            self.pos += 4
            return True
        if self.text.startswith("false", self.pos):
            self.pos += 5
            return False
        if self.text.startswith("null", self.pos):
            self.pos += 4
            return None
        raise JSParseError(
            f"Token inesperado '{ch}' na posição {self.pos} "
            f"(contexto: {self.text[self.pos:self.pos + 30]!r})"
        )

    def _parse_array(self) -> List[Any]:
        assert self.text[self.pos] == "["
        self.pos += 1
        result: List[Any] = []
        while True:
            ch = self._peek()
            if ch == "]":
                self.pos += 1
                return result
            result.append(self.parse_value())
            ch = self._peek()
            if ch == ",":
                self.pos += 1
                continue
            if ch == "]":
                self.pos += 1
                return result
            raise JSParseError(f"Esperado ',' ou ']' no array na posição {self.pos}")

    def _parse_object(self) -> Dict[str, Any]:
        assert self.text[self.pos] == "{"
        self.pos += 1
        result: Dict[str, Any] = {}
        while True:
            ch = self._peek()
            if ch == "}":
                self.pos += 1
                return result
            if ch in ('"', "'"):
                key = self._parse_string()
            else:
                key = self._parse_identifier()
            if self._peek() != ":":
                raise JSParseError(
                    f"Esperado ':' após chave '{key}' na posição {self.pos}"
                )
            self.pos += 1
            result[key] = self.parse_value()
            ch = self._peek()
            if ch == ",":
                self.pos += 1
                continue
            if ch == "}":
                self.pos += 1
                return result
            raise JSParseError(
                f"Esperado ',' ou '}}' no objeto na posição {self.pos}"
            )

    def _parse_identifier(self) -> str:
        self._skip_ws_and_comments()
        start = self.pos
        while self.pos < self.n and (
            self.text[self.pos].isalnum() or self.text[self.pos] in "_$"
        ):
            self.pos += 1
        if self.pos == start:
            raise JSParseError(f"Identificador esperado na posição {self.pos}")
        return self.text[start:self.pos]

    def _parse_string(self) -> str:
        quote = self.text[self.pos]
        self.pos += 1
        chars: List[str] = []
        escapes = {
            "n": "\n",
            "r": "\r",
            "t": "\t",
            "\\": "\\",
            '"': '"',
            "'": "'",
            "/": "/",
            "b": "\b",
            "f": "\f",
        }
        while self.pos < self.n:
            ch = self.text[self.pos]
            self.pos += 1
            if ch == quote:
                return "".join(chars)
            if ch == "\\":
                if self.pos >= self.n:
                    raise JSParseError("Escape incompleto no fim da string")
                esc = self.text[self.pos]
                self.pos += 1
                if esc in escapes:
                    chars.append(escapes[esc])
                elif esc == "u":
                    hex_digits = self.text[self.pos:self.pos + 4]
                    if len(hex_digits) != 4:
                        raise JSParseError("Escape \\uXXXX inválido")
                    chars.append(chr(int(hex_digits, 16)))
                    self.pos += 4
                elif esc == "x":
                    hex_digits = self.text[self.pos:self.pos + 2]
                    if len(hex_digits) != 2:
                        raise JSParseError("Escape \\xXX inválido")
                    chars.append(chr(int(hex_digits, 16)))
                    self.pos += 2
                else:
                    chars.append(esc)
            else:
                chars.append(ch)
        raise JSParseError("String não fechada")

    def _parse_number(self) -> Any:
        self._skip_ws_and_comments()
        m = re.match(r"-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?", self.text[self.pos:])
        if not m:
            raise JSParseError(f"Número inválido na posição {self.pos}")
        raw = m.group(0)
        self.pos += len(raw)
        return float(raw) if ("." in raw or "e" in raw or "E" in raw) else int(raw)


def extrair_array_js(conteudo: str, padrao_atribuicao: str) -> List[Any]:
    m = re.search(padrao_atribuicao, conteudo)
    if not m:
        raise JSParseError(f"Padrão esperado não encontrado: {padrao_atribuicao}")
    idx = conteudo.find("[", m.end() - 1)
    if idx == -1:
        raise JSParseError("Início de array '[' não encontrado")
    parser = JSLiteralParser(conteudo, idx)
    valor = parser.parse_value()
    if not isinstance(valor, list):
        raise JSParseError("Valor extraído não é uma lista")
    return valor


def extrair_objeto_js(conteudo: str, padrao_atribuicao: str) -> Dict[str, Any]:
    m = re.search(padrao_atribuicao, conteudo)
    if not m:
        raise JSParseError(f"Padrão esperado não encontrado: {padrao_atribuicao}")
    idx = conteudo.find("{", m.end() - 1)
    if idx == -1:
        raise JSParseError("Início de objeto '{' não encontrado")
    parser = JSLiteralParser(conteudo, idx)
    valor = parser.parse_value()
    if not isinstance(valor, dict):
        raise JSParseError("Valor extraído não é um objeto")
    return valor


# =============================================================================
# Verificador léxico de delimitadores JS/CSS
# =============================================================================

def verificar_delimitadores_js(codigo: str) -> List[str]:
    erros: List[str] = []
    pilha: List[Tuple[str, int]] = []
    pares = {"{": "}", "(": ")", "[": "]"}
    fechamentos = set(pares.values())

    i = 0
    n = len(codigo)
    linha = 1

    while i < n:
        ch = codigo[i]

        if ch == "\n":
            linha += 1
            i += 1
            continue

        if codigo.startswith("//", i):
            nl = codigo.find("\n", i)
            if nl == -1:
                break
            i = nl + 1
            linha += 1
            continue

        if codigo.startswith("/*", i):
            end = codigo.find("*/", i + 2)
            if end == -1:
                erros.append(f"Comentário /* iniciado na linha {linha} não foi fechado")
                break
            linha += codigo[i:end + 2].count("\n")
            i = end + 2
            continue

        if ch in ('"', "'"):
            quote = ch
            inicio_linha = linha
            i += 1
            fechou = False
            while i < n:
                c = codigo[i]
                if c == "\\":
                    if i + 1 < n and codigo[i + 1] == "\n":
                        linha += 1
                    i += 2
                    continue
                if c == "\n":
                    erros.append(
                        f"String ({quote}) iniciada na linha {inicio_linha} não fechada antes da quebra de linha"
                    )
                    linha += 1
                    i += 1
                    fechou = True
                    break
                if c == quote:
                    fechou = True
                    i += 1
                    break
                i += 1
            if not fechou:
                erros.append(f"String ({quote}) iniciada na linha {inicio_linha} não foi fechada")
            continue

        if ch == "`":
            inicio_linha = linha
            i += 1
            fechou = False
            brace_depth = 0
            while i < n:
                c = codigo[i]
                if c == "\\":
                    if i + 1 < n and codigo[i + 1] == "\n":
                        linha += 1
                    i += 2
                    continue
                if c == "\n":
                    linha += 1
                if brace_depth == 0:
                    if c == "`":
                        fechou = True
                        i += 1
                        break
                    if codigo.startswith("${", i):
                        brace_depth = 1
                        i += 2
                        continue
                else:
                    if c in ('"', "'"):
                        q = c
                        i += 1
                        while i < n and codigo[i] != q:
                            if codigo[i] == "\\":
                                i += 2
                                continue
                            if codigo[i] == "\n":
                                linha += 1
                            i += 1
                        i += 1
                        continue
                    if c == "{":
                        brace_depth += 1
                    elif c == "}":
                        brace_depth -= 1
                i += 1
            if not fechou:
                erros.append(f"Template string (`) iniciada na linha {inicio_linha} não foi fechada")
            continue

        if ch == "/":
            prev = codigo[:i].rstrip()
            ultimo = prev[-1] if prev else ""
            if ultimo in ("", "(", "[", "{", ",", "=", ":", "!", "?", "&", "|", ";", "\n") or prev.endswith("return"):
                j = i + 1
                em_classe = False
                achou_fim = False
                while j < n and codigo[j] != "\n":
                    cj = codigo[j]
                    if cj == "\\":
                        j += 2
                        continue
                    if cj == "[":
                        em_classe = True
                    elif cj == "]":
                        em_classe = False
                    elif cj == "/" and not em_classe:
                        achou_fim = True
                        j += 1
                        while j < n and codigo[j].isalpha():
                            j += 1
                        break
                    j += 1
                if achou_fim:
                    i = j
                    continue

        if ch in pares:
            pilha.append((ch, linha))
        elif ch in fechamentos:
            if not pilha:
                erros.append(f"Delimitador '{ch}' sem abertura correspondente na linha {linha}")
            else:
                aberto, linha_abertura = pilha.pop()
                if pares[aberto] != ch:
                    erros.append(
                        f"Delimitador '{aberto}' (linha {linha_abertura}) fechado com '{ch}' (linha {linha})"
                    )
        i += 1

    for aberto, linha_abertura in pilha:
        erros.append(f"Delimitador '{aberto}' aberto na linha {linha_abertura} não foi fechado")

    return erros


def verificar_delimitadores_css(css: str) -> List[str]:
    erros: List[str] = []
    i = 0
    n = len(css)
    linha = 1
    depth = 0
    while i < n:
        ch = css[i]
        if ch == "\n":
            linha += 1
            i += 1
            continue
        if css.startswith("/*", i):
            end = css.find("*/", i + 2)
            if end == -1:
                erros.append(f"Comentário CSS /* iniciado na linha {linha} não foi fechado")
                break
            linha += css[i:end + 2].count("\n")
            i = end + 2
            continue
        if ch in ('"', "'"):
            q = ch
            inicio = linha
            i += 1
            fechou = False
            while i < n:
                if css[i] == "\\":
                    i += 2
                    continue
                if css[i] == "\n":
                    linha += 1
                if css[i] == q:
                    fechou = True
                    i += 1
                    break
                i += 1
            if not fechou:
                erros.append(f"String CSS ({q}) iniciada na linha {inicio} não foi fechada")
            continue
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth < 0:
                erros.append(f"Chave '}}' extra no CSS na linha {linha}")
                depth = 0
        i += 1
    if depth > 0:
        erros.append(f"{depth} bloco(s) '{{' aberto(s) no CSS sem fechamento '}}'")
    return erros


# =============================================================================
# Parser HTML para index.html
# =============================================================================

class IndexHTMLInspector(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.ids: List[str] = []
        self.scripts: List[str] = []
        self.stylesheets: List[str] = []
        self.filter_cats: List[str] = []
        self.i18n_keys: Set[str] = set()
        self.has_title = False
        self.has_charset_utf8 = False

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        attr_map = dict(attrs)
        if "id" in attr_map and attr_map["id"]:
            self.ids.append(attr_map["id"])
        if tag == "script" and attr_map.get("src"):
            self.scripts.append(attr_map["src"])  # type: ignore[arg-type]
        if tag == "link" and attr_map.get("rel") == "stylesheet" and attr_map.get("href"):
            self.stylesheets.append(attr_map["href"])  # type: ignore[arg-type]
        if tag == "button" and "filter-btn" in (attr_map.get("class") or "").split():
            if attr_map.get("data-cat"):
                self.filter_cats.append(attr_map["data-cat"])  # type: ignore[arg-type]
        for attr_name in (
            "data-i18n",
            "data-i18n-html",
            "data-i18n-placeholder",
            "data-i18n-title",
            "data-i18n-aria",
        ):
            if attr_map.get(attr_name):
                self.i18n_keys.add(attr_map[attr_name])  # type: ignore[arg-type]
        if tag == "title":
            self.has_title = True
        if tag == "meta" and (attr_map.get("charset") or "").lower() == "utf-8":
            self.has_charset_utf8 = True


# =============================================================================
# Etapas de validação
# =============================================================================

def ler_utf8(path: Path, report: ValidationReport) -> Optional[str]:
    try:
        return path.read_text(encoding="utf-8")
    except UnicodeDecodeError as exc:
        report.error(f"Arquivo '{path.relative_to(ROOT)}' não é UTF-8 válido: {exc}")
        return None
    except OSError as exc:
        report.error(f"Não foi possível ler '{path.relative_to(ROOT)}': {exc}")
        return None


def validar_estrutura_e_arquivos(report: ValidationReport) -> bool:
    report.section("1. Estrutura de Arquivos e Codificação UTF-8")
    essenciais = [
        ROOT / "index.html",
        ROOT / "game.js",
        ROOT / "style.css",
        ROOT / "atualizar_musicas.bat",
        ROOT / "dados",
        ROOT / "dados" / "i18n.js",
        ROOT / "dados" / "musicas.js",
        ROOT / "dados" / "en",
    ]
    for arquivo, _, _, _ in BANCOS_ESPERADOS:
        essenciais.append(ROOT / "dados" / arquivo)
        essenciais.append(ROOT / "dados" / "en" / arquivo)

    tudo_existe = True
    for p in essenciais:
        if not p.exists():
            report.error(f"Arquivo/pasta essencial ausente: {p.relative_to(ROOT)}")
            tudo_existe = False

    if not (ROOT / "songs").exists():
        report.warn("Pasta 'songs/' não existe (o jogo funciona sem trilha, mas não tocará músicas).")

    arquivos_texto = [
        ROOT / "index.html",
        ROOT / "game.js",
        ROOT / "style.css",
        ROOT / "atualizar_musicas.bat",
    ]
    if (ROOT / "dados").exists():
        arquivos_texto.extend(sorted((ROOT / "dados").glob("*.js")))
    if (ROOT / "dados" / "en").exists():
        arquivos_texto.extend(sorted((ROOT / "dados" / "en").glob("*.js")))

    utf8_ok = 0
    for arq in arquivos_texto:
        if arq.exists() and ler_utf8(arq, report) is not None:
            utf8_ok += 1

    if tudo_existe:
        report.ok(f"Todos os arquivos essenciais encontrados ({utf8_ok} arquivos de texto em UTF-8 válido).")
    return tudo_existe


def validar_html_e_dom(report: ValidationReport) -> Tuple[Set[str], List[str], Set[str]]:
    report.section("2. HTML, Referências e Sincronização com game.js")
    index_path = ROOT / "index.html"
    game_path = ROOT / "game.js"
    html_text = ler_utf8(index_path, report)
    game_text = ler_utf8(game_path, report)
    if html_text is None or game_text is None:
        return set(), [], set()

    inspector = IndexHTMLInspector()
    try:
        inspector.feed(html_text)
    except Exception as exc:
        report.error(f"Erro ao interpretar index.html: {exc}")
        return set(), [], set()

    if inspector.has_charset_utf8:
        report.ok("index.html declara <meta charset='UTF-8'>.")
    else:
        report.warn("index.html não declara <meta charset='UTF-8'>.")

    contagem_ids = Counter(inspector.ids)
    duplicados = [id_ for id_, c in contagem_ids.items() if c > 1]
    if duplicados:
        report.error(f"IDs duplicados no index.html: {', '.join(duplicados)}")
    else:
        report.ok(f"Nenhum ID duplicado no index.html ({len(inspector.ids)} IDs únicos).")

    faltando_refs = []
    for ref in inspector.stylesheets + inspector.scripts:
        if ref.startswith(("http://", "https://", "//")):
            continue
        if not (ROOT / ref).exists():
            faltando_refs.append(ref)
    if faltando_refs:
        report.error(f"Arquivos referenciados no index.html não encontrados: {', '.join(faltando_refs)}")
    else:
        report.ok(
            f"Todos os {len(inspector.stylesheets)} CSS e {len(inspector.scripts)} scripts do index.html existem."
        )

    if "game.js" in inspector.scripts:
        idx_game = inspector.scripts.index("game.js")
        depois_game = [s for s in inspector.scripts[idx_game + 1:] if s.startswith("dados/")]
        if depois_game:
            report.error(f"Scripts de dados carregados DEPOIS de game.js: {', '.join(depois_game)}")
        else:
            report.ok("Ordem de carregamento dos scripts está correta (dados/*.js antes de game.js).")

    ids_html = set(inspector.ids)
    ids_js = set(re.findall(r'document\.getElementById\(\s*["\']([^"\']+)["\']\s*\)', game_text))
    faltando_ids = sorted(ids_js - ids_html)
    if faltando_ids:
        report.error(
            f"IDs buscados em game.js via getElementById() mas ausentes no index.html: {', '.join(faltando_ids)}"
        )
    else:
        report.ok(f"Todos os {len(ids_js)} IDs usados por game.js existem no index.html.")

    return ids_html, inspector.filter_cats, inspector.i18n_keys


def validar_i18n(report: ValidationReport, html_i18n_keys: Set[str]) -> None:
    report.section("3. Dicionário de Internacionalização (dados/i18n.js)")
    i18n_path = ROOT / "dados" / "i18n.js"
    conteudo = ler_utf8(i18n_path, report)
    if conteudo is None:
        return

    erros_delim = verificar_delimitadores_js(conteudo)
    if erros_delim:
        for e in erros_delim[:5]:
            report.error(f"dados/i18n.js: {e}")
        return

    try:
        i18n = extrair_objeto_js(conteudo, r"window\.PERFIL_I18N\s*=")
    except JSParseError as exc:
        report.error(f"Erro ao interpretar dados/i18n.js: {exc}")
        return

    pt = i18n.get("pt")
    en = i18n.get("en")
    if not isinstance(pt, dict) or not isinstance(en, dict):
        report.error("dados/i18n.js deve definir objetos 'pt' e 'en'.")
        return

    chaves_pt = set(pt.keys())
    chaves_en = set(en.keys())
    so_pt = sorted(chaves_pt - chaves_en)
    so_en = sorted(chaves_en - chaves_pt)
    if so_pt:
        report.error(f"Chaves presentes em PT mas ausentes em EN no i18n.js: {', '.join(so_pt)}")
    if so_en:
        report.error(f"Chaves presentes em EN mas ausentes em PT no i18n.js: {', '.join(so_en)}")
    if not so_pt and not so_en:
        report.ok(f"Chaves PT e EN estão 100% sincronizadas ({len(chaves_pt)} chaves em cada idioma).")

    # Verifica chaves data-i18n usadas no index.html
    faltando_html_pt = sorted(html_i18n_keys - chaves_pt)
    faltando_html_en = sorted(html_i18n_keys - chaves_en)
    if faltando_html_pt:
        report.error(f"Chaves data-i18n do index.html ausentes em PT: {', '.join(faltando_html_pt)}")
    if faltando_html_en:
        report.error(f"Chaves data-i18n do index.html ausentes em EN: {', '.join(faltando_html_en)}")
    if not faltando_html_pt and not faltando_html_en:
        report.ok(f"Todas as {len(html_i18n_keys)} chaves data-i18n do index.html existem em PT e EN.")

    # Verifica errorMessages em ambos os idiomas
    for lang_code, pack in (("PT", pt), ("EN", en)):
        msgs = pack.get("errorMessages")
        if not isinstance(msgs, list) or len(msgs) == 0 or any(not isinstance(m, str) or not m.strip() for m in msgs):
            report.error(f"errorMessages inválido ou vazio em {lang_code} (dados/i18n.js).")
        else:
            report.ok(f"errorMessages ({lang_code}): {len(msgs)} frases válidas.")


def validar_game_js(report: ValidationReport) -> Tuple[Set[str], List[List[str]]]:
    report.section("4. Sintaxe e Integridade de game.js")
    game_path = ROOT / "game.js"
    game_text = ler_utf8(game_path, report)
    if game_text is None:
        return set(), []

    erros_delim = verificar_delimitadores_js(game_text)
    if erros_delim:
        for e in erros_delim:
            report.error(f"game.js: {e}")
    else:
        report.ok("Delimitadores, strings e comentários de game.js estão balanceados.")

    node_bin = shutil.which("node")
    if node_bin:
        arquivos_js = (
            [game_path]
            + sorted((ROOT / "dados").glob("*.js"))
            + sorted((ROOT / "dados" / "en").glob("*.js"))
        )
        falhas_node = []
        for arq in arquivos_js:
            res = subprocess.run([node_bin, "--check", str(arq)], capture_output=True, text=True)
            if res.returncode != 0:
                falhas_node.append((arq.relative_to(ROOT), res.stderr.strip()))
        if falhas_node:
            for nome, err in falhas_node:
                report.error(f"node --check falhou em {nome}: {err}")
        else:
            report.ok(f"node --check passou em todos os {len(arquivos_js)} arquivos JS.")
    else:
        report.info("Node.js não instalado no PATH — validação JS executada pelo parser nativo em Python.")

    palavras_ligacao: Set[str] = set()
    try:
        lista_lig = extrair_array_js(game_text, r"const\s+PALAVRAS_LIGACAO\s*=\s*new\s+Set\(")
        nao_norm = [p for p in lista_lig if not isinstance(p, str) or p != normalizar_texto(p)]
        palavras_ligacao = {p for p in lista_lig if isinstance(p, str)}
        if nao_norm:
            report.error(
                f"PALAVRAS_LIGACAO contém itens não normalizados (com acento/maiúscula): {nao_norm}"
            )
        else:
            report.ok(f"PALAVRAS_LIGACAO válida ({len(palavras_ligacao)} termos PT/EN normalizados).")
    except JSParseError as exc:
        report.error(f"Não foi possível analisar PALAVRAS_LIGACAO em game.js: {exc}")

    grupos_sinonimos: List[List[str]] = []
    try:
        grupos = extrair_array_js(game_text, r"const\s+GRUPOS_SINONIMOS\s*=")
        nao_norm_sin = []
        for idx, g in enumerate(grupos):
            if not isinstance(g, list) or len(g) < 2:
                report.warn(f"GRUPOS_SINONIMOS[{idx}] tem menos de 2 termos: {g}")
                continue
            for termo in g:
                if not isinstance(termo, str) or termo != normalizar_texto(termo):
                    nao_norm_sin.append(termo)
            grupos_sinonimos.append(g)
        if nao_norm_sin:
            report.error(
                f"GRUPOS_SINONIMOS contém termos com acento/maiúscula (nunca irão bater!): {nao_norm_sin}"
            )
        else:
            report.ok(f"GRUPOS_SINONIMOS válido ({len(grupos_sinonimos)} grupos PT/EN normalizados).")
    except JSParseError as exc:
        report.error(f"Não foi possível analisar GRUPOS_SINONIMOS em game.js: {exc}")

    return palavras_ligacao, grupos_sinonimos


def validar_style_css(report: ValidationReport) -> None:
    report.section("5. Integridade de style.css")
    css_path = ROOT / "style.css"
    css_text = ler_utf8(css_path, report)
    if css_text is None:
        return

    erros_css = verificar_delimitadores_css(css_text)
    if erros_css:
        for e in erros_css:
            report.error(f"style.css: {e}")
    else:
        report.ok("Chaves, strings e comentários de style.css estão balanceados.")

    classes_obrigatorias = [
        ".hidden",
        ".lang-toggle-btn",
        ".flag-icon",
        ".cat-pessoa",
        ".cat-lugar",
        ".cat-animal",
        ".cat-objeto",
        ".cat-filmes",
        ".cat-eventos",
        ".cat-especial",
    ] + [f".strip-{i}" for i in range(1, 11)]

    ausentes = [cls for cls in classes_obrigatorias if not re.search(rf"{re.escape(cls)}\b", css_text)]
    if ausentes:
        report.error(f"Classes CSS essenciais ausentes em style.css: {', '.join(ausentes)}")
    else:
        report.ok(f"Todas as {len(classes_obrigatorias)} classes essenciais (idioma, categorias, faixas 1-10 e .hidden) presentes.")


def validar_bancos_cartas(
    report: ValidationReport, filter_cats: List[str]
) -> Tuple[List[Dict[str, Any]], Dict[str, Dict[str, Any]]]:
    report.section("6. Validação dos 7 Bancos PT (dados/*.js) e 7 Bancos EN (dados/en/*.js)")
    dados_dir = ROOT / "dados"
    en_dir = dados_dir / "en"
    todas_cartas_pt: List[Dict[str, Any]] = []
    mapa_en: Dict[str, Dict[str, Any]] = {}
    ids_vistos_pt: Dict[str, str] = {}
    ids_vistos_en: Dict[str, str] = {}
    respostas_vistas_pt: Dict[str, List[str]] = defaultdict(list)
    respostas_vistas_en: Dict[str, List[str]] = defaultdict(list)
    categorias_encontradas: Set[str] = set()
    spoilers_pt: List[str] = []
    spoilers_en: List[str] = []

    for arquivo, chave_banco, categoria_esperada, prefixo_id in BANCOS_ESPERADOS:
        path_pt = dados_dir / arquivo
        path_en = en_dir / arquivo

        # --- PT ---
        ids_deste_banco: List[str] = []
        if not path_pt.exists():
            report.error(f"Banco PT ausente: dados/{arquivo}")
            continue
        conteudo_pt = ler_utf8(path_pt, report)
        if conteudo_pt is None:
            continue
        erros_delim = verificar_delimitadores_js(conteudo_pt)
        if erros_delim:
            for e in erros_delim[:5]:
                report.error(f"dados/{arquivo}: {e}")
            continue
        try:
            cartas_pt = extrair_array_js(
                conteudo_pt, rf"window\.PERFIL_BANCOS\.{re.escape(chave_banco)}\s*="
            )
        except JSParseError as exc:
            report.error(f"Erro ao interpretar dados/{arquivo}: {exc}")
            continue

        erros_banco_pt = 0
        for idx, card in enumerate(cartas_pt):
            ref = f"dados/{arquivo}[{idx}]"
            if not isinstance(card, dict):
                report.error(f"{ref}: item não é um objeto")
                erros_banco_pt += 1
                continue

            cid = card.get("id")
            cat = card.get("categoria")
            resp = card.get("resposta")
            aliases = card.get("aliases")
            dicas = card.get("dicas")

            if not isinstance(cid, str) or not cid.strip():
                report.error(f"{ref}: campo 'id' ausente ou inválido")
                erros_banco_pt += 1
            else:
                ref = f"{cid} (PT/{arquivo})"
                ids_deste_banco.append(cid)
                if cid in ids_vistos_pt:
                    report.error(f"ID duplicado '{cid}' em dados/{arquivo} e {ids_vistos_pt[cid]}")
                    erros_banco_pt += 1
                else:
                    ids_vistos_pt[cid] = f"dados/{arquivo}"
                if not cid.startswith(prefixo_id):
                    report.warn(f"{ref}: ID fora do padrão esperado '{prefixo_id}XX'")

            if cat != categoria_esperada:
                report.error(f"{ref}: categoria '{cat}' diferente da esperada '{categoria_esperada}'")
                erros_banco_pt += 1
            else:
                categorias_encontradas.add(cat)

            if not isinstance(resp, str) or not resp.strip():
                report.error(f"{ref}: campo 'resposta' ausente ou vazio")
                erros_banco_pt += 1
            else:
                respostas_vistas_pt[normalizar_texto(resp)].append(ref)

            if aliases is not None:
                if not isinstance(aliases, list) or any(
                    not isinstance(a, str) or not a.strip() for a in aliases
                ):
                    report.error(f"{ref}: campo 'aliases' deve ser lista de strings não vazias")
                    erros_banco_pt += 1

            if categoria_esperada == "Especial":
                temas = card.get("temas")
                dica0 = card.get("dica0")
                temas_ok = (
                    isinstance(temas, list)
                    and len(temas) > 0
                    and all(isinstance(t, str) and t.strip() for t in temas)
                )
                dica0_ok = isinstance(dica0, str) and bool(dica0.strip())
                if not (temas_ok or dica0_ok):
                    report.error(f"{ref}: carta Especial sem 'temas' válido nem 'dica0'")
                    erros_banco_pt += 1

            if not isinstance(dicas, list) or len(dicas) != 10:
                qtd = len(dicas) if isinstance(dicas, list) else "inválido"
                report.error(f"{ref}: deve ter exatamente 10 dicas (encontrado: {qtd})")
                erros_banco_pt += 1
            else:
                dicas_norm_set: Set[str] = set()
                resp_norm = normalizar_texto(resp) if isinstance(resp, str) else ""
                for di, d in enumerate(dicas, start=1):
                    if not isinstance(d, str) or not d.strip():
                        report.error(f"{ref}: dica {di} vazia ou inválida")
                        erros_banco_pt += 1
                        continue
                    dn = normalizar_texto(d)
                    if dn in dicas_norm_set:
                        report.error(f"{ref}: dica {di} repetida dentro da mesma carta")
                        erros_banco_pt += 1
                    dicas_norm_set.add(dn)
                    if resp_norm and len(resp_norm) >= 4:
                        if re.search(rf"(?:^|\s){re.escape(resp_norm)}(?:$|\s)", dn):
                            spoilers_pt.append(f"{ref} -> Dica {di} contém '{resp}'")

            todas_cartas_pt.append(card)

        # --- EN ---
        erros_banco_en = 0
        cartas_en: List[Dict[str, Any]] = []
        if not path_en.exists():
            report.error(f"Banco EN ausente: dados/en/{arquivo}")
            erros_banco_en += 1
        else:
            conteudo_en = ler_utf8(path_en, report)
            if conteudo_en is not None:
                erros_delim_en = verificar_delimitadores_js(conteudo_en)
                if erros_delim_en:
                    for e in erros_delim_en[:5]:
                        report.error(f"dados/en/{arquivo}: {e}")
                    erros_banco_en += 1
                else:
                    try:
                        cartas_en = extrair_array_js(
                            conteudo_en, rf"window\.PERFIL_BANCOS_EN\.{re.escape(chave_banco)}\s*="
                        )
                    except JSParseError as exc:
                        report.error(f"Erro ao interpretar dados/en/{arquivo}: {exc}")
                        erros_banco_en += 1

        ids_en_deste_banco: List[str] = []
        for idx, card_en in enumerate(cartas_en):
            ref = f"dados/en/{arquivo}[{idx}]"
            if not isinstance(card_en, dict):
                report.error(f"{ref}: item não é um objeto")
                erros_banco_en += 1
                continue
            cid = card_en.get("id")
            resp = card_en.get("resposta")
            aliases = card_en.get("aliases")
            dicas = card_en.get("dicas")

            if not isinstance(cid, str) or not cid.strip():
                report.error(f"{ref}: campo 'id' ausente ou inválido")
                erros_banco_en += 1
            else:
                ref = f"{cid} (EN/{arquivo})"
                ids_en_deste_banco.append(cid)
                if cid in ids_vistos_en:
                    report.error(f"ID EN duplicado '{cid}' em dados/en/{arquivo} e {ids_vistos_en[cid]}")
                    erros_banco_en += 1
                else:
                    ids_vistos_en[cid] = f"dados/en/{arquivo}"
                    mapa_en[cid] = card_en

            if not isinstance(resp, str) or not resp.strip():
                report.error(f"{ref}: campo 'resposta' ausente ou vazio")
                erros_banco_en += 1
            else:
                respostas_vistas_en[normalizar_texto(resp)].append(ref)

            if aliases is not None:
                if not isinstance(aliases, list) or any(
                    not isinstance(a, str) or not a.strip() for a in aliases
                ):
                    report.error(f"{ref}: campo 'aliases' deve ser lista de strings não vazias")
                    erros_banco_en += 1

            if categoria_esperada == "Especial":
                temas = card_en.get("temas")
                dica0 = card_en.get("dica0")
                temas_ok = (
                    isinstance(temas, list)
                    and len(temas) > 0
                    and all(isinstance(t, str) and t.strip() for t in temas)
                )
                dica0_ok = isinstance(dica0, str) and bool(dica0.strip())
                if not (temas_ok or dica0_ok):
                    report.error(f"{ref}: carta Especial EN sem 'temas' válido nem 'dica0'")
                    erros_banco_en += 1

            if not isinstance(dicas, list) or len(dicas) != 10:
                qtd = len(dicas) if isinstance(dicas, list) else "inválido"
                report.error(f"{ref}: deve ter exatamente 10 dicas EN (encontrado: {qtd})")
                erros_banco_en += 1
            else:
                dicas_norm_set_en: Set[str] = set()
                resp_norm_en = normalizar_texto(resp) if isinstance(resp, str) else ""
                for di, d in enumerate(dicas, start=1):
                    if not isinstance(d, str) or not d.strip():
                        report.error(f"{ref}: dica EN {di} vazia ou inválida")
                        erros_banco_en += 1
                        continue
                    dn = normalizar_texto(d)
                    if dn in dicas_norm_set_en:
                        report.error(f"{ref}: dica EN {di} repetida dentro da mesma carta")
                        erros_banco_en += 1
                    dicas_norm_set_en.add(dn)
                    if resp_norm_en and len(resp_norm_en) >= 4:
                        if re.search(rf"(?:^|\s){re.escape(resp_norm_en)}(?:$|\s)", dn):
                            spoilers_en.append(f"{ref} -> Clue {di} contains '{resp}'")

        # Checa paridade 1-para-1 de IDs entre PT e EN
        set_pt_b = set(ids_deste_banco)
        set_en_b = set(ids_en_deste_banco)
        faltando_en = sorted(set_pt_b - set_en_b)
        sobrando_en = sorted(set_en_b - set_pt_b)
        if faltando_en:
            report.error(f"IDs em dados/{arquivo} sem tradução em dados/en/{arquivo}: {', '.join(faltando_en[:10])}")
            erros_banco_en += 1
        if sobrando_en:
            report.error(f"IDs extras em dados/en/{arquivo} que não existem em PT: {', '.join(sobrando_en[:10])}")
            erros_banco_en += 1

        if erros_banco_pt == 0 and erros_banco_en == 0:
            report.ok(
                f"{arquivo}: {len(cartas_pt)} cartas PT + {len(cartas_en)} cartas EN válidas e pareadas (categoria '{categoria_esperada}')."
            )

    # Respostas duplicadas PT / EN
    dups_pt = {k: v for k, v in respostas_vistas_pt.items() if len(v) > 1}
    if dups_pt:
        for norm_r, ocorrencias in sorted(dups_pt.items()):
            report.warn(f"Resposta PT repetida ('{norm_r}'): {', '.join(ocorrencias)}")
    else:
        report.ok(f"Todas as {len(todas_cartas_pt)} cartas PT têm respostas únicas.")

    dups_en = {k: v for k, v in respostas_vistas_en.items() if len(v) > 1}
    if dups_en:
        for norm_r, ocorrencias in sorted(dups_en.items()):
            report.warn(f"Resposta EN repetida ('{norm_r}'): {', '.join(ocorrencias)}")
    else:
        report.ok(f"Todas as {len(mapa_en)} cartas EN têm respostas únicas.")

    # Botões de categoria
    if filter_cats:
        cats_html = {c for c in filter_cats if c != "Todas"}
        faltando_no_html = categorias_encontradas - cats_html
        extras_no_html = cats_html - categorias_encontradas
        if faltando_no_html:
            report.error(f"Categorias nos bancos sem botão no index.html: {', '.join(sorted(faltando_no_html))}")
        if extras_no_html:
            report.error(f"Botões de categoria no index.html sem cartas correspondentes: {', '.join(sorted(extras_no_html))}")
        if not faltando_no_html and not extras_no_html:
            report.ok("Botões de filtro do index.html batem 100% com as 7 categorias dos bancos.")

    # Relato de possíveis spoilers
    for label, lista_sp in (("PT", spoilers_pt), ("EN", spoilers_en)):
        if lista_sp:
            if report.verbose:
                for sp in lista_sp:
                    report.warn(f"Possível spoiler ({label}): {sp}")
            else:
                amostra = "; ".join(lista_sp[:3])
                report.warn(
                    f"{len(lista_sp)} dica(s) {label} contêm a resposta literal (possível spoiler). "
                    f"Ex.: {amostra}. Rode com --verbose para listar todas."
                )
        else:
            report.ok(f"Nenhuma dica {label} contém a própria resposta literal (0 spoilers detectados).")

    report.info(f"Total geral: {len(todas_cartas_pt)} cartas PT | {len(mapa_en)} traduções EN.")
    return todas_cartas_pt, mapa_en


def validar_musicas(report: ValidationReport) -> None:
    report.section("7. Trilha Sonora (songs/ vs dados/musicas.js)")
    musicas_js = ROOT / "dados" / "musicas.js"
    songs_dir = ROOT / "songs"

    conteudo = ler_utf8(musicas_js, report)
    if conteudo is None:
        return

    try:
        lista_js = extrair_array_js(conteudo, r"window\.PERFIL_MUSICAS\s*=")
    except JSParseError as exc:
        report.error(f"Erro ao interpretar dados/musicas.js: {exc}")
        return

    if not all(isinstance(x, str) and x.strip() for x in lista_js):
        report.error("dados/musicas.js contém itens inválidos ou vazios.")
        return

    cont = Counter(lista_js)
    dups = [m for m, c in cont.items() if c > 1]
    if dups:
        report.error(f"Músicas duplicadas em dados/musicas.js: {', '.join(dups)}")

    arquivos_disco: Set[str] = set()
    if songs_dir.exists():
        for arq in songs_dir.iterdir():
            if arq.is_file() and arq.suffix.lower() in EXTENSOES_AUDIO:
                arquivos_disco.add(arq.name)

    set_js = set(lista_js)
    faltando_no_disco = sorted(set_js - arquivos_disco)
    nao_listadas_no_js = sorted(arquivos_disco - set_js)

    if faltando_no_disco:
        resumo = ", ".join(faltando_no_disco[:5])
        extra = f" (+{len(faltando_no_disco) - 5} outras)" if len(faltando_no_disco) > 5 else ""
        report.error(
            f"{len(faltando_no_disco)} música(s) listada(s) em dados/musicas.js não existem em songs/: "
            f"{resumo}{extra}. Rode atualizar_musicas.bat para sincronizar!"
        )
    if nao_listadas_no_js:
        resumo = ", ".join(nao_listadas_no_js[:5])
        extra = f" (+{len(nao_listadas_no_js) - 5} outras)" if len(nao_listadas_no_js) > 5 else ""
        report.warn(
            f"{len(nao_listadas_no_js)} música(s) em songs/ ainda não estão em dados/musicas.js: "
            f"{resumo}{extra}. Rode atualizar_musicas.bat para incluir."
        )

    if not faltando_no_disco and not nao_listadas_no_js and not dups:
        report.ok(
            f"dados/musicas.js e pasta songs/ estão 100% sincronizados ({len(lista_js)} músicas)."
        )


def validar_limites_github(report: ValidationReport) -> None:
    report.section("8. Tamanhos de Arquivos e Limites do GitHub")
    total_bytes = 0
    songs_bytes = 0
    arquivos_grandes_erro: List[Tuple[str, float]] = []
    arquivos_grandes_aviso: List[Tuple[str, float]] = []

    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in {".git", "__pycache__", ".venv", "venv"}]
        for fname in filenames:
            fpath = Path(dirpath) / fname
            try:
                size = fpath.stat().st_size
            except OSError:
                continue
            total_bytes += size
            rel = str(fpath.relative_to(ROOT)).replace("\\", "/")
            if rel.startswith("songs/"):
                songs_bytes += size
            mb = size / (1024 * 1024)
            if mb >= GITHUB_HARD_LIMIT_MB:
                arquivos_grandes_erro.append((rel, mb))
            elif mb >= GITHUB_WARN_FILE_MB:
                arquivos_grandes_aviso.append((rel, mb))

    total_mb = total_bytes / (1024 * 1024)
    songs_mb = songs_bytes / (1024 * 1024)

    if arquivos_grandes_erro:
        for rel, mb in arquivos_grandes_erro:
            report.error(f"Arquivo ultrapassa limite rígido de 100 MB do GitHub: {rel} ({mb:.2f} MB)")
    else:
        report.ok("Nenhum arquivo individual ultrapassa o limite de 100 MB do GitHub.")

    for rel, mb in arquivos_grandes_aviso:
        report.warn(f"Arquivo grande (>50 MB, aviso do GitHub): {rel} ({mb:.2f} MB)")

    if total_mb > GITHUB_WARN_REPO_MB:
        report.warn(
            f"Projeto está pesado para Git ({total_mb:.2f} MB no total; songs/ = {songs_mb:.2f} MB). "
            "Considere reduzir músicas ou ignorar songs/ no .gitignore."
        )
    else:
        report.ok(f"Tamanho total do projeto adequado para GitHub: {total_mb:.2f} MB (songs/ = {songs_mb:.2f} MB).")

    git_dir = ROOT / ".git"
    if git_dir.exists():
        git_bytes = sum(p.stat().st_size for p in git_dir.rglob("*") if p.is_file())
        git_mb = git_bytes / (1024 * 1024)
        if git_mb > GITHUB_WARN_REPO_MB and git_mb > total_mb + 50:
            report.warn(
                f"A pasta .git ocupa {git_mb:.2f} MB (muito maior que os arquivos atuais: {total_mb:.2f} MB). "
                "Arquivos removidos continuam no histórico local e ainda seriam enviados no git push."
            )
        elif git_mb > GITHUB_WARN_REPO_MB:
            report.info(f"Tamanho atual do histórico local (.git): {git_mb:.2f} MB.")


def validar_logica_comparacao(
    report: ValidationReport,
    palavras_ligacao: Set[str],
    grupos_sinonimos: List[List[str]],
    cartas_pt: List[Dict[str, Any]],
    mapa_en: Dict[str, Dict[str, Any]],
) -> None:
    report.section("9. Testes Automatizados da Comparação Bilíngue (PT + EN)")

    mapa_sinonimos: Dict[str, Set[str]] = defaultdict(set)
    for grupo in grupos_sinonimos:
        for p in grupo:
            mapa_sinonimos[p].update(grupo)

    def remover_artigo_inicial(s: str) -> str:
        return re.sub(r"^(o|a|os|as|um|uma|uns|umas|the|an)\s+", "", s, flags=re.IGNORECASE).strip()

    def extrair_palavras_principais(s: str) -> List[str]:
        tokens = [t for t in s.split(" ") if t]
        if len(tokens) <= 1:
            return tokens
        filtrados = [t for t in tokens if t not in palavras_ligacao]
        return filtrados if filtrados else tokens

    def palavras_equivalentes(w1: str, w2: str) -> bool:
        if w1 == w2:
            return True
        if len(w2) >= 3 and levenshtein(w1, w2) <= 1:
            return True
        for s in mapa_sinonimos.get(w1, ()):
            if s == w2 or (len(s) >= 4 and levenshtein(s, w2) <= 1):
                return True
        for s in mapa_sinonimos.get(w2, ()):
            if s == w1 or (len(s) >= 4 and levenshtein(w1, s) <= 1):
                return True
        return False

    def verificar_resposta(chute_bruto: str, card: Dict[str, Any], en_card: Optional[Dict[str, Any]] = None) -> bool:
        chute = normalizar_texto(chute_bruto)
        if not chute:
            return False
        chute_sem_art = remover_artigo_inicial(chute)
        tokens_chute = extrair_palavras_principais(chute)
        chute_principal = " ".join(tokens_chute)

        brutos = [card.get("resposta", ""), *(card.get("aliases") or [])]
        if en_card:
            brutos.extend([en_card.get("resposta", ""), *(en_card.get("aliases") or [])])

        candidatos = list(dict.fromkeys(c for c in (normalizar_texto(x) for x in brutos) if c))

        for alvo in candidatos:
            alvo_sem_art = remover_artigo_inicial(alvo)
            tokens_alvo = extrair_palavras_principais(alvo)
            alvo_principal = " ".join(tokens_alvo)

            for s1, s2 in (
                (chute, alvo),
                (chute_sem_art, alvo_sem_art),
                (chute_principal, alvo_principal),
            ):
                if not s1 or not s2:
                    continue
                if s1 == s2:
                    return True
                if len(s2) >= 3 and levenshtein(s1, s2) <= 1:
                    return True

            if tokens_chute and len(tokens_chute) == len(tokens_alvo):
                if all(palavras_equivalentes(a, b) for a, b in zip(tokens_chute, tokens_alvo)):
                    return True
        return False

    falhas_auto = 0
    for card in cartas_pt:
        cid = card.get("id", "")
        en_card = mapa_en.get(cid)
        resp = card.get("resposta", "")
        if not verificar_resposta(resp, card, en_card):
            report.error(f"Carta {cid} não aceita a própria resposta PT '{resp}'")
            falhas_auto += 1
        for alias in card.get("aliases") or []:
            if not verificar_resposta(alias, card, en_card):
                report.error(f"Carta {cid} não aceita o próprio alias PT '{alias}'")
                falhas_auto += 1
        if en_card:
            resp_en = en_card.get("resposta", "")
            if not verificar_resposta(resp_en, card, en_card):
                report.error(f"Carta {cid} não aceita a própria resposta EN '{resp_en}'")
                falhas_auto += 1
            for alias_en in en_card.get("aliases") or []:
                if not verificar_resposta(alias_en, card, en_card):
                    report.error(f"Carta {cid} não aceita o próprio alias EN '{alias_en}'")
                    falhas_auto += 1

    if falhas_auto == 0:
        report.ok(
            f"Todas as {len(cartas_pt)} cartas aceitam suas respostas e aliases em AMBOS os idiomas (PT e EN)."
        )

    # Casos unitários bilíngues + sinônimos PT/EN + símbolo π
    card_einstein = {"resposta": "Albert Einstein", "aliases": ["Einstein"]}
    card_pandemia_pt = {"resposta": "Pandemia de COVID-19", "aliases": ["COVID-19"]}
    card_pandemia_en = {"resposta": "COVID-19 Pandemic", "aliases": ["Coronavirus Pandemic"]}
    card_buraco_pt = {"resposta": "Buraco Negro", "aliases": ["Buracos Negros"]}
    card_buraco_en = {"resposta": "Black Hole", "aliases": ["Black Holes"]}
    card_pi_pt = {"resposta": "Número Pi", "aliases": ["Pi", "π"]}
    card_pi_en = {"resposta": "Pi", "aliases": ["Number Pi"]}

    casos = [
        ("albert einstein", card_einstein, None, True, "caixa baixa"),
        ("Albert Einsten", card_einstein, None, True, "1 letra errada (Levenshtein=1)"),
        ("the Albert Einstein", card_einstein, None, True, "artigo inicial EN"),
        ("Isaac Newton", card_einstein, None, False, "resposta errada"),
        ("Epidemia da COVID 19", card_pandemia_pt, card_pandemia_en, True, "sinônimo PT + palavra de ligação"),
        ("Coronavirus Outbreak", card_pandemia_pt, card_pandemia_en, True, "sinônimo EN (pandemic=outbreak)"),
        ("Black Hole", card_buraco_pt, card_buraco_en, True, "resposta EN aceita no card PT"),
        ("Buraco Negro", card_buraco_pt, card_buraco_en, True, "resposta PT aceita no card bilíngue"),
        ("π", card_pi_pt, card_pi_en, True, "símbolo grego π normalizado para pi"),
        ("   ", card_einstein, None, False, "chute vazio"),
    ]
    falhas_unit = 0
    for chute, c_pt, c_en, esperado, desc in casos:
        obtido = verificar_resposta(chute, c_pt, c_en)
        if obtido != esperado:
            report.error(
                f"Teste unitário falhou ({desc}): chute={chute!r}, esperado={esperado}, obtido={obtido}"
            )
            falhas_unit += 1
    if falhas_unit == 0:
        report.ok(f"Todos os {len(casos)} testes unitários bilíngues passaram.")


# =============================================================================
# Ponto de entrada
# =============================================================================

def main() -> int:
    parser = argparse.ArgumentParser(
        description="Validador centralizado do projeto PERFIL Universitário (PT / EN)."
    )
    parser.add_argument(
        "-v", "--verbose", action="store_true", help="Exibe detalhes completos de avisos."
    )
    parser.add_argument(
        "--strict", action="store_true", help="Trata avisos como erro (exit code 1)."
    )
    args = parser.parse_args()

    report = ValidationReport(verbose=args.verbose)

    validar_estrutura_e_arquivos(report)
    _, filter_cats, html_i18n_keys = validar_html_e_dom(report)
    validar_i18n(report, html_i18n_keys)
    palavras_ligacao, grupos_sinonimos = validar_game_js(report)
    validar_style_css(report)
    cartas_pt, mapa_en = validar_bancos_cartas(report, filter_cats)
    validar_musicas(report)
    validar_limites_github(report)
    validar_logica_comparacao(report, palavras_ligacao, grupos_sinonimos, cartas_pt, mapa_en)

    report.print_report()

    if report.errors > 0:
        return 1
    if args.strict and report.warnings > 0:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
