"""O que some de um e-mail antes de o texto ir para o Claude: senhas, códigos de acesso, cartões, chaves e links de entrada.

Funciona por regras, sem IA. Troca só o valor por "[escondido]" e deixa o resto, para dar para saber do que o e-mail fala.
Na dúvida, esconde. Os números do dia a dia (pedido, boleto, rastreio, telefone, data, preço) ficam.
O que ainda pode passar está no LEIA-ME.
"""

import re

ESCONDIDO = "[escondido]"
I = re.IGNORECASE

# O número que vem logo depois de uma destas palavras é do dia a dia.
COTIDIANO = re.compile(r"(?:\b(?:pedidos?|protocolos?|rastre\w+|encomendas?|objetos?|cep|faturas?|boletos?|digit[áa]vel|barras|notas?(?: fiscal)?|nf-?e?|chave de acesso|matr[íi]culas?|inscri[çc][ãa]o"
                       r"|processos?|editais|edital|lei|artigos?|voos?|reservas?|localizador|cupo(?:m|ns)|clientes?|contratos?|instala[çc][ãa]o|alunos?|disciplinas?|turmas?|cnpj|cpf|rg|ramal|salas?|bloco|km|final|finais|terminad[oa]s? em"
                       r"|chamados?|solicita[çc][ãa]o|requisi[çc][ãa]o|request|meeting|envelope|ag[êe]ncia|compras?|recibo|comprovante|nsu|ref(?:er[êe]ncia|erence)?\.?|case|ordem|guia|lote|s[ée]rie|serial|patrim[ôo]nio|modelo|model|vers[ãa]o|version|sku|ean"
                       r"|orders?|invoice|tracking|booking|reservation|flight|paper|submission|ticket|customer|room|ending in|isbn|issn|doi)\b|R\$|US\$|€|©|\+"
                       r"|\b(?:rua|av\.?|avenida|pra[çc]a|rodovia|estrada|alameda|travessa|street|avenue|road)\b[^\n\d]{0,40},)"
                       r"(?:[\s:#(-]|\b(?:n[º°o.]*|n[úu]meros?|number|id|conta|é|is|d[aeo])(?!\w)|\b\w*\d[\w-]*(?:\s*[,/]\s*|\s+(?:e|and|ou|or)\s+)"
                       r"|\bd[aeo]s?\s+(?!senha|c[óo]digo|acesso|token|chave|nova|pin|login|entrada)[^\W\d]+(?=\s*(?::|é\b|is\b)))*$", I)  # "pedidos 4821, 4822 e ", "protocolo de atendimento: "
TELEFONE = re.compile(r"(?:\btel\w*|fone|\bligue|central|atendimento|suporte|\bsac|whats\w*|\bcall|phone|contato|\(\d\d\))(?:\s+de\s+\w+)?[\s:.]*(?:para\s+)?(?:[\d() -]{8,20}(?:ou|or|e|and|/|,)\s*)*$", I)
DATA = re.compile(r"\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?|\d{4}-\d\d-\d\d|\d{1,2}(?:h|:)\d{0,2}(?:min)?|(?:19|20)\d\d(?:[ /-](?:19|20)\d\d)?|\d{1,2} (?:19|20)\d\d")
PIX = re.compile(r"\b000201[^\n]{20,600}?6304[0-9A-Fa-f]{4}\b")  # o "copia e cola" inteiro, que só serve para pagar


def do_cotidiano(texto, onde):
    antes = texto[max(0, onde - 70):onde]
    return COTIDIANO.search(antes) or re.match(r"\d{4}[ -]\d{4}(?!\d)", texto[onde:onde + 10]) and TELEFONE.search(antes)


# ---------- Chaves e cartões ----------

CHAVES = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)"
                    r"|\b(?:sk-[\w-]{16,}|[sr]k_(?:live|test)_\w{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|hf_\w{20,}|npm_\w{30,}"
                    r"|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|GOCSPX-[\w-]{10,}|ya29\.[\w-]{20,}|xox[abprs]-[\w-]{10,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{4,}|\d{8,10}:[\w-]{35})", re.DOTALL)
# Uma palavra comprida que mistura maiúscula, minúscula e número, ou uma mais curta que mistura também um símbolo: chave ou senha, mesmo sem rótulo.
EMBARALHADA = re.compile(r"(?<![\w/.@&?=%-])(?!\S{1,60}@\S{1,60}\.\w)(?=\S{0,60}[a-z])(?=\S{0,60}[A-Z])(?=\S{0,60}\d)(?:[\w-]{20,}|(?=[\w.-]{1,40}[$#!%&*@^~+?]\w)[\w.$#!%&*@^~+?-]{7,40}[\w$#!%&*?])(?![\w$#!%&*@^~+=-]|\.\w)")
VIRADAS = re.compile(r"(?<=[a-z])(?=[A-Z\d])|(?<=[A-Z])(?=\d)|(?<=\d)(?=[A-Za-z])")
RECIBO_DO_PIX = re.compile(r"[ED]\d{20}\w{11}")
# Com o começo e os grupos de um cartão (16 números; 15 no Amex, 14 no Diners), e nunca um pedaço de um número maior.
CARTAO = re.compile(r"(?<![\w.,/])(?<!\d[ -])(?:(?:[3-6]\d{3}|2[2-7]\d\d)(?:[ -]?\d{4}){3}|3[47]\d\d[ -]?\d{6}[ -]?\d{5}|3[068]\d\d[ -]?\d{6}[ -]?\d{4})(?![\w/]|[ -]?\d|[.,]\d)")


def do_cartao(m):
    numeros = re.sub(r"\D", "", m[0])
    soma = sum(sum(divmod(int(n) * (1 + i % 2), 10)) for i, n in enumerate(reversed(numeros)))  # a conta que todo cartão fecha
    certo = not soma % 10 or re.search(r"cart[ãa]o|\bcard\b", m.string[max(0, m.start() - 60):m.start()], I)
    return ESCONDIDO if certo and not do_cotidiano(m.string, m.start()) else m[0]


def da_embaralhada(m):
    com_simbolo = re.search(r"[^\w-]", m[0])
    misturada = any(len(VIRADAS.findall(pedaco)) >= 3 for pedaco in re.split("[_-]", m[0]) if len(pedaco) > 7)  # e não um nome de arquivo
    return ESCONDIDO if (com_simbolo or misturada) and not RECIBO_DO_PIX.fullmatch(m[0]) else m[0]


# ---------- Links ----------

LINK = re.compile(r"(?:(?:https?://|www\.)|(?<![\w@/.-])(?:[a-z0-9-]{1,40}\.){1,4}(?:com|org|net|br|io|app|dev|me|co|link|ly)/)[^\s<>\"'\])]+", I)
SO_A_PAGINA = re.compile(r"(?:https?://|www\.)?[^/\s?#]+(?:/(?:login|entrar|signin|sign-in|portal|acesso)?/?)?[.,;:]*", I)  # sem nada que identifique a pessoa
PEQUENAS = r"(?:(?:a|à|o|ao|de|da|do|sua|seu|minha|uma|nova|your|my|the|new)\s+){0,3}"
# Quem tem o link de um destes assuntos entra na conta.
ENTRADA = re.compile(rf"(?:redefin|recuper|troc|cri|alter|mud|renov|cadastr|defin|escolh|esquec|reset|chang|set|creat|forg[eo]t|recover|updat|choos)\w*\s+{PEQUENAS}(?:senha|password)\b"
                     rf"|password\s+(?:reset|recovery|change)|recuper\w*\s+{PEQUENAS}(?:acesso|conta)\b|(?:re)?(?:ativ|desbloque|recover|unlock|activat)\w*\s+{PEQUENAS}(?:conta|account|access)\b|account recovery"
                     rf"|(?:confirm|verifi|valid|verify)\w*\s+{PEQUENAS}(?:e-?mail|endere[çc]o de e-?mail|conta|account|identidade|identity)\b"
                     r"|link\s+(?:m[áa]gico|(?:\w+\s+){0,2}(?:de|para|to)\s+(?:(?:fazer|sign|log)\s+)?(?:acess\w*|login|entrar|entrada|in)\b)|(?:magic|log[- ]?in|sign[- ]?in|(?:one|single)[- ](?:time|use))[- ]link|link\s+(?:de uso\s+)?[úu]nico|without (?:logging|signing) in|(?:entr|acess|login|sign in|log in)\w*\s+(?:[^\s.]+\s+){0,2}(?:sem senha|com um clique|automatic\w+)"
                     rf"|cli(?:qu|ck)\w*\s+(?:\w+\s+){{0,4}}(?:para\s+(?:entrar|fazer login|acessar\s+{PEQUENAS}conta)|to\s+(?:log|sign)\s+in)\b", I)
LINK_DE_ENTRADA = re.compile(r"token=|otp=|oobcode=|[?&](?:code|auth|key|ticket|hash|sig|signature|secret|session|sid)=|passwordless|/magic[/#?]|magic-?_?(?:link|login)|(?:nova|alterar|criar|trocar|esqueci)[-_](?:a[-_])?senha|/(?:senha|password)\b(?!-)"
                             r"|(?:reset|forgot|redefin\w*|recover\w*|recuper\w*)(?:[-_/]?(?:a[-_]|de[-_])?(?:senha|password|acesso|conta|account|access)|(?:\.\w{2,5})?[/?][\w=&?-]{6})|password[-_/]?(?:reset|recover)", I)  # e não "prova de recuperação"


def sem_links(texto, contexto):
    """Só os links perto da frase que fala da conta. Se ela estiver no assunto, todos."""
    no_assunto = ENTRADA.search(contexto)

    def trocar(m):
        if SO_A_PAGINA.fullmatch(m[0]):
            return m[0]
        antes, depois = texto[max(0, m.start() - 300):m.start()], texto[m.end():m.end() + 60].split("\n")[0]
        return ESCONDIDO if no_assunto or LINK_DE_ENTRADA.search(m[0]) or ENTRADA.search(antes) or ENTRADA.search(depois) else m[0]
    return LINK.sub(trocar, texto)


# ---------- Senhas ----------

# Um rótulo ("senha"), o que ele tem no meio ("do Wi-Fi"), uma ligação (":", "=", "é") e o valor.
NOME = re.compile(r"(?P<par>(?:usu[áa]rio|login|user(?:name)?|e-?mail|matr[íi]cula)\s*(?:e|/|&|and)\s*(?:a\s+)?)?(?<![?&])\b(?:"
                  r"(?P<palavra>(?:contra-?)?senhas?|palavra[- ]passe|contrase[ñn]a|mot de passe|passwort|pass(?:words?|code|wd)|(?:pwd|psw|(?<!boarding )pass)(?=\s*[:=]))"
                  r"|(?P<frase>passphrase|frase (?:secreta|de recupera[çc][ãa]o)|(?:seed|recovery|secret) phrase|(?:segredo|combina[çc][ãa]o) d[aeo] (?:cofre|cadeado|mala|arm[áa]rio))"
                  r"|(?P<pin>pin)|token|cvv|cvc|c[óo]digo de seguran[çc]a|security code|puk|assinatura eletr[ôo]nica|chave (?:d[ae] (?:api|rede)|secreta|pr[ée]-?compartilhada|de (?:acesso|seguran[çc]a|configura[çc][ãa]o|ativa[çc][ãa]o|licen[çc]a|criptografia))"
                  r"|(?:api|secret|private|access|setup|license|pre-?shared)[ _-]?key|psk|client[ _]secret|(?P<chave>chave(?!s? pix)|key))\b", I)
LIGA = re.compile(r"\s*:(?!//)[\s>]*|[ \t]*(?P<sinal>=>?|->|→)[ \t]*|\s+(?P<ser>é|eh|is|são|será|are)\b:?\s+|(?P<traco>\s+[-–]\s+|[ \t]*\|[ \t]*|\s+para\s+|(?<=ed) to |(?<=set) to )", I)
VALOR = re.compile(r"(?:(?:[oa]s?|the|n[úu]meros?)\s+)?(?P<valor>[\"“'‘«][^\"”'’»\n]{2,60}[\"”'’»]|\S{3,200})", I)
FIM_DO_MEIO = re.compile(r"[\n:=!?;]|\.(?!\w)")
FORTE = re.compile(r"\w[@#$%&*_+^~!?=]|[a-zà-ú][A-Z]")  # tem cara de senha, e não de palavra
# "a senha expira em 30 dias: troque", "senha: o link não vale mais": isto é conversa, não uma senha.
CONVERSA = re.compile(r"\b(?:expir|venc|foi|est[áa]|precis|deve|pode|alter|mud|troc|redefin|atualiz|criad|n[ãa]o\b|us[ea]\b|utiliz|cli(?:que|ck)|acess|m[íi]nimo|link|has\b|will|must|was\b|should|can\b|not?\b|chang|reset|this\b)\w*", I)
OUTRO_NOME = re.compile(r"(?:usu[áa]rio|user(?:name)?|e-?mail|address|nome|name|motivo|reason|site|em|at|on|with|com)$", I)  # "senha trocada para o usuário: ana"
COMUM = re.compile(r"(?:obrigat|pessoa|intransfer|necess|opciona|inv[áa]lid|v[áa]lid|incorret|corret|errad|diferent|igua|mesm|[úu]nic|tempor|provis|antig|curt|f[áa]c[ie]|dif[íi]c|segur|insegur|vencid|expirad|alterad|atualizad"
                   r"|trocad|redefinid|criad|gerad|enviad|exigid|aceit|permitid|proibid|bloquead|habilitad|ativad|desativad|usad|protegid|criptografad|suportad|recomendad|solicitad|informad|confirmad|autorizad|significativ|renovad"
                   r"|required|option|mandator|personal|temporar|invalid|valid|correct|incorrect|wrong|weak|strong|easy|short|different|unique|secur|expir|chang|updat|reset|creat|generat|allow|enabl|disabl|block|accept|support"
                   r"|need|missing|empty|stor|protect|encrypt|hidden|unavail|avail|case|secret)\w*|(?:nov|long|fort|frac|salv)[oae]s?|atua(?:l|is)|ok(?:ay)?|n[ãa]o|uma?|muito|seu|sua|your|not|how|only|very|too|new|old|same|safe|set|sent|used|for", I)
EXPLICA = re.compile(r"(?:\w{2,}(?:[aiu]d|st|it)[oa]s?|d[aeo]s?|para|por|que|como|se|s[óo]|sem\w*|com\w*|em|n[ao]s?|apenas|tamb[ée]m|agora|bem|mais|menos|algo|quem|onde|est[ae]|ess[ae]|aquel[ae]|isso|cpf|cnpj|rg|data|n[úu]mero|d[íi]gitos?|primeir\w+|[úu]ltim\w+|respons\w+|suficient\w+"
                     r"|a|an|the|to|of|in|on|by|at|from|if|only|also|always|now|more|less|something|what|when|where|one|its?|senhas?|passwords?|\w+(?:mente|ed|ly|ing))$", I)  # "a senha é composta por 8 letras", "a senha é o CPF do titular"
ACABOU = re.compile(r"\s*(?:$|[.,;!?)\"'”(\n]|(?:e|and|tudo|all|com|with|sem|em m[ai]\w+)\b)")  # "a senha é abacaxi e vale até sexta", "é abacaxi tudo junto"
SEM_LIGA = re.compile(r"\s+(?P<valor>(?=\S{0,60}\d)\S{3})|(?P<meio>(?:[ \t]+[^\W\d]+){1,4})[ \t]+(?P<numero>\d{4,8})(?![\w/-]|[.,:]\d)")  # "PIN 4821", "senha inicial 4821"
ALGARISMO = "(?:zero|uma?|dois|duas|tr[êe]s|quatro|cinco|seis|meia|sete|oito|nove|one|two|three|four|five|six|seven|eight|nine)"
# "o cofre abre com 1407", "a combinação é 7-19-33", "o wifi é tainha frita 1962", "está protegida, a palavra é Maracujá", "agora é 7391#"
SEM_NOME = re.compile(r"(\b(?:abr|destrav|desarm|desbloque|open|unlock)\w*\s+(?:com|with)\s+(?:(?:o|a|the)\s+)?(?:(?:c[óo]digo|senha|sequ[êe]ncia|combina[çc][ãa]o|code)\s+)?)[*#]?(?:\d{4,8}|\d(?:-\d){3,7})(?!\d)"
                      r"|(\b(?:combina[çc][ãa]o|combination|segredo|cadeado|cofre|padlock)\b[^.\d]{0,60}?[\s:])(?:[a-z]-)?\d{1,2}(?:[ -]\d{1,2}){2,5}(?![\d/])"
                      r"|(\bwi-?fi\b[^\n.:;!?,\d]{0,50}?\s(?:é|eh|is)\s+)(?!(?:d[aeo]s?|em|na|no|um|uma)\s)(?:[^\W\d]+ ){0,3}[\w@#$%&*!-]*\d{2}[\w@#$%&*!-]*(?!\s*(?:mega|gb|mb|[gm]hz|m\b|%|anos|dias))(?!\w)"
                      r"|(\b(?:proteg\w+|senha|portaria|porteir\w+|entrar|abrir|abre|libera\w*)\b[^\[]{0,100}?\bpalavra(?:-chave| secreta| m[áa]gica| de seguran[çc]a)?(?:\s*:|\s+(?:é|eh)\b)\s*)(?!(?:sua|seu|minha|nossa|a|o|que|uma?|muito|não)\b)[^\s.,;()]{3,}"
                      r"|(\b(?:informe|diga|fale|say|tell)\b[^\n.]{0,40}\b(?:palavra|word)\s+)(?:[\"“'][^\"”'\n]{3,30}[\"”']|(?-i:[A-ZÀ-Ú]{4,})(?!\w))"
                      rf"|\b{ALGARISMO}(?:[\s,-]+(?:e\s+)?{ALGARISMO}){{3,}}\b|(?<![\w/&#])[*#]?\d{{4,8}}#(?!\w)", I)
MAIS = re.compile(r"(?:[ \t]+(?:(?:ou|or|e|and)[ \t]+)?(?=\S*\d)[\w@#$%&*!?^~+=-]{2,14}(?![\w:/]))*")  # o resto de uma senha em grupos
RESTO = re.compile(r"(?:[ \t]+(?!\S+:)[^\s.;|]+){0,4}")  # o resto de uma senha feita de palavras
ATE_O_NUMERO = re.compile(r"(?:[ \t]+(?!(?:e|é|a|o|at[ée]|vale|n[ao]|para|por|em|sala|ramal)\b)[^\W\d]+){0,4}[ \t]+\d{1,8}(?=[ \t]*(?:[.,;()\n]|$))", I)  # "a senha é pipoca com manteiga 7"
FRASE_TODA = re.compile(r"[^.\n]*(?:\n[ \t]*(?:\d{1,2}[.)]?[ \t]*)?\w+[ \t]*(?=\n|$))*")  # até o fim da frase, ou a lista de palavras
OUTRO = re.compile(r"(?:\s*(?:[/|,+-]|e\b|and\b)?\s*\S{3,})?")  # em "usuário e senha: ana / x", o x
OUTRA = re.compile(r"[.,;]?\s+(?:e\s+|and\s+)?(?:a|the)\s+(?:d[aeo]s?|outra|one for|other)\b[^\n:=.]{0,40}?(?::|\s(?:é|is)\s)\s*(?P<valor>[^\s,;]{3,})", I)  # "a senha do alarme é x e a do portão é y"
NA_LINHA = re.compile(r"(://[^\s/:@]*:)[^\s/@]+(?=@)|(\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_(?:PASS|PASSWORD|PWD|SECRET|TOKEN|KEY|SENHA)\s*[:=]\s*)(?!\[)\S+")  # banco://ana:x@casa, MINHA_KEY=x
# Sem rótulo, mas com cara de senha e perto de se falar dela: "Sua senha foi trocada. Agora é kZ7wq2Lp.", "kZ7wq2Lp é a senha"
SOLTA = re.compile(r"(?<![\w/@.:#-])(?=\S{0,32}\d)(?=\S{0,32}[A-Za-z])(?![A-Za-z]+-?\d\b|[A-Z][A-Za-z]*-?\d\d\b|\d+[a-z]{1,8}\b|\d{1,2}h\d\d)[\w!@#$%&*?^~+=-]{6,32}(?![\w/@]|\.\w)")
ANTES_DELA = re.compile(r"\b(?:senha|password|passcode|palavra-passe|login|wi-?fi|vpn|cofre|root|(?:consegu\w+|n[ãa]o) (?:entrar|logar))\b[^\[]*$|\b(?:senhas|passwords|logins|credencia\w+|credentials?)\b[^$]*$", I)
SENHA_NO_ASSUNTO = re.compile(r"\b(?:senhas?|passwords?|passcode|pin|palavra-passe)\b", I)
DEPOIS_DELA = re.compile(r"\W*(?:é|eh|is|para)\s+(?:(?:a|sua|minha|nossa|nova|your|the|my|our|new)\s+)*(?:senha|password)\b", I)


def fim_da_senha(texto, nome, meio, liga, v):
    """Até onde vai a senha, ou None se aquilo não é uma senha."""
    valor = v["valor"].rstrip(".,;!?)*`")
    fim, conversa = v.start("valor") + len(valor), CONVERSA.search(meio)
    if len(valor) == 200:
        fim = re.compile(r"\S*").match(texto, fim).end()
    direta, fraca = liga and not liga["ser"] and not liga["traco"], not liga or liga["traco"]
    if len(re.sub(r"\W", "", valor)) < 3 or ESCONDIDO in v["valor"] or valor.endswith(":") or LINK.match(valor):
        return None
    # "sua senha foi trocada, protocolo: 4821" não é a senha; "senha do aluno: 4821" é.
    if (fraca or conversa or re.search(r",|\b(?:e|and)\b", meio)) and (do_cotidiano(texto, v.start("valor")) or DATA.fullmatch(valor)):
        return None
    if re.match(r"(?:\d{4}[ .]?){11}", texto[v.start("valor"):]):  # a chave de uma nota fiscal
        return None
    if nome["chave"] and not re.fullmatch(r"(?=.*[A-Za-z])(?=.*\d.*\d).{8,}", valor):
        return None  # "a chave da sala 1204"
    if nome["pin"]:
        return fim if re.fullmatch(r"\d{4,8}", valor) else None  # "pin GPIO17" é eletrônica
    if nome["frase"]:
        return FRASE_TODA.match(texto, fim).end()
    if fraca and re.fullmatch(r"\W*[\w.+-]+@[\w-]+(?:\.[\w-]+)+\W*", valor):
        return None  # "senha enviada para ana@exemplo.com"
    if nome["par"] and not fraca and (direta or not COMUM.fullmatch(valor)):
        return OUTRO.match(texto, fim).end()
    if re.search(r"\d", valor) or nome["palavra"] and (FORTE.search(valor) or valor[0] in "\"“'‘«"):
        return MAIS.match(texto, fim).end()
    if not nome["palavra"] or fraca or liga["sinal"] and meio:
        return None  # token e chave nunca são uma palavra comum
    if direta:  # "senha: cavalo bateria"
        fim = RESTO.match(texto, fim).end()
        return None if conversa or CONVERSA.search(texto, v.start("valor"), fim) or OUTRO_NOME.search(meio) or "," in re.sub(r"\(.*?\)", "", meio) else fim
    if ate_o_numero := ATE_O_NUMERO.match(texto, fim):
        return ate_o_numero.end()
    if "," in meio or COMUM.fullmatch(valor):
        return None
    ate_o_fim = RESTO.match(texto, fim).end()  # "a senha é jabuticaba azul do quintal"
    return fim if ACABOU.match(texto, fim) else None if EXPLICA.match(valor) or CONVERSA.search(texto, v.start("valor"), ate_o_fim) or ":" in texto[ate_o_fim:ate_o_fim + 40].split("\n")[0].split(".")[0] else ate_o_fim


def depois_do_nome(texto, nome):
    """O começo e o fim de cada senha que este rótulo anuncia: a que vem encostada nele e a que vem depois de uma ligação."""
    v, fim = SEM_LIGA.match(texto, nome.end()), 0
    if v and not LIGA.search(v[0]) and not CONVERSA.search(v["meio"] or ""):
        valor = re.compile(r"(?P<valor>\S{1,200})").match(texto, v.start("numero") if v["meio"] else v.start("valor"))
        if fim := fim_da_senha(texto, nome, "", None, valor) or 0:
            yield valor.start(), fim
    for liga in LIGA.finditer(texto, nome.end(), nome.end() + 80):
        meio = texto[nome.end():liga.start()]
        if FIM_DO_MEIO.search(meio):
            return
        v = VALOR.match(texto, liga.end())
        if v and v.start("valor") >= fim and (fim := fim_da_senha(texto, nome, meio, liga, v) or fim) > v.start("valor"):
            yield v.start("valor"), fim
            return


def sem_senhas(texto, contexto):
    texto = SEM_NOME.sub(lambda m: next(filter(None, m.groups()), "") + ESCONDIDO, NA_LINHA.sub(lambda m: (m[1] or m[2]) + ESCONDIDO, texto))
    partes, feito, de = [], 0, 0
    while nome := NOME.search(texto, de):
        de = nome.end()
        for comeco, fim in depois_do_nome(texto, nome):
            while comeco:
                partes += [texto[feito:comeco], ESCONDIDO]
                feito = de = fim
                outra = OUTRA.match(texto, fim)
                comeco, fim = (outra.start("valor"), outra.start("valor") + len(outra["valor"].rstrip(".!?)"))) if outra else (0, fim)
    texto = "".join(partes) + texto[feito:]
    no_assunto = len(contexto) < 300 and SENHA_NO_ASSUNTO.search(contexto)

    def solta(m):
        fala = no_assunto and m.start() < COMECO or ANTES_DELA.search(texto, max(0, m.start() - 150), m.start()) or DEPOIS_DELA.match(texto, m.end())
        return ESCONDIDO if fala and not do_cotidiano(texto, m.start()) else m[0]
    return SOLTA.sub(solta, texto)


# ---------- Códigos de acesso ----------

# Códigos que não abrem nada.
DE_OUTRA_COISA = (r"(?:barras|ean|sku|benefici\w+|cedente|im[óo]vel|munic\w+|vaga|refer\w+|livro|rastre\w*|cliente|aluno|estudante|disciplina|curso|turma|produto|item|pe[çc]a|pedido|reserva|cupom|desconto|promo\w*|indica[çc][ãa]o|convite|matr[íi]cula|inscri\w*|edital|pix|boleto|fatura"
                  r"|evento|erro|fonte|aberto|postal|[ée]tica|conduta|honra|civil|penal|florestal|tribut\w+|eleitoral|consumidor|defesa|tr[âa]nsito|postagem|qr|zip|area|source|bar|discount|coupon|voucher|referral|tracking|order|product|country|dress|error|status|exit|booking|reservation)\b")
NAO = rf"(?!\s+(?:d[aeo]s?\s+)?{DE_OUTRA_COISA})"
# As frases que anunciam um código.
ANUNCIO = re.compile(r"\bc[óo]d(?:igos?|\b\.?)\s+(?:[\w-]+\s+){0,3}?(?:verific|valida|acess|seguran|confirma|autentic|autoriza|login|ativa[çc]|recupera|redefini|identific|libera|desbloque|backup|alternativ|emerg[êe]ncia|tempor|provis|descart|[úu]nico|otp|sms|pin\b|guard|d[íi]gitos)"
                     r"|(?:verification|security|access|confirmation|log[- ]?in|sign[- ]?in|authentication|authenticator|single[- ]use|one[- ]?time|temporary|activation|recovery|backup|validation|reset|guard|2fa)\s+(?:[\w-]+\s+){0,2}?(?:codes?|passcodes?|pins?)\b|(?:single[- ]use|one[- ]?time|temporary)\s+password"
                     rf"|\b(?:OTP|2FA|MFA)\b|\b(?:seus?|your)\s+(?:(?!{DE_OUTRA_COISA})[\w.-]+\s+){{0,3}}?(?:c[óo]digos?|c[óo]d\b\.?|codes?)\b{NAO}"
                     rf"|\b(?:us[ea]|utiliz[ea]|digit[ea]|inform[ea]|insira|inserindo|digitando|copi[ea]|col[ea]|compartilh[ea]|repasse|ped[ei]|solicita|requer|enter|entering|type|paste|copy|share)\s+(?:e\s+cole\s+)?(?:(?!{DE_OUTRA_COISA})[\w-]+\s+){{0,3}}?(?:c[óo]digos?|c[óo]d\b\.?|codes?|n[úu]meros?(?! d[aeo])|numbers?)\b{NAO}"
                     rf"|\b(?:(?:seguinte|following)\s+(?:c[óo]digo|c[óo]d\b\.?|code)|(?:c[óo]digo|c[óo]d\b\.?|code)\s+(?:a seguir|abaixo|acima|below|above))\b"
                     rf"|\b(?:com|with)\s+(?:o|este|esse|seu|the|this|your)\s+(?:c[óo]digo|code)\b{NAO}|\b(?:nov[oa]s?|new)\s+(?:c[óo]digos?|c[óo]d\b\.?|codes?|combina[çc][ãa]o)\b{NAO}|\bc[óo]digos?\s+novos?\b"
                     r"|c[óo]digo\s+(?:d[aeo]\s+(?:port[ãa]o|porta|cofre|alarme|cadeado|fechadura|pr[ée]dio|teclado|elevador|garagem|arm[áa]rio|quarto)|que\s+(?:\w+\s+){0,3}?(?:cheg|envi|mand|receb|aparec))"
                     r"|c[óo]digo\b[^\n.]{0,40}\b(?:para|pra|p/)\s*(?:entrar|acessar|logar|verificar|confirmar|iniciar|concluir|continuar|ativar|liberar|validar|autorizar|desbloquear|finalizar)|(?:entrar|acessar|logar|verificar|login)\b[^\n.]{0,50}\bc[óo]digo\b" + NAO +
                     r"|\b(?:fechadura|cadeado|cofre|n?o teclado|keypad|padlock|door (?:access|code)|gate code|tela de (?:ativa[çc][ãa]o|login))\b"
                     r"|\b(?:ativ|liber|desbloque|activat|unlock)\w*\s+(?:(?:o|a|seu|sua|your|the)\s+)?(?:app|aplicativo|conta|dispositivo|celular|aparelho|computador|device|account)\b"
                     r"|\bcode\b[^\n.]{0,40}\bto\s+(?:log|sign|verify|confirm|access|continue)|\b(?:expir|val[ei]|v[áa]lid)\w*\s+(?:[^\W\d]+\s+){0,3}\d+\s*min", I)
# 1234 a 12345678, G-482913, 482 913, 4829-1301, 4 8 2 9 1 3, R4K7Q, a7f3k9, 4f8a2-9c1d7; e só com letras: KQX-PWB, KQXPWB, cobre-vulto-rubi-mira
CODIGO = re.compile(r"(?<![\w/.,$@-])(?<!\d:)(?:[A-Z]{1,3}-\d{4,8}|(?<=igite )[A-Z]{1,3} \d{3,8}|\d(?:\s\d){3,7}|\d{2,4}(?:[ -]\d{2,4}){1,3}|\d{3,16}"
                    r"|(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[A-Za-z0-9]{4,10}(?:-[A-Za-z0-9]{4,10}){0,4}|(?P<so_letras>[A-Z]{3,5}(?:-[A-Z]{3,5}){1,4}|[A-Z]{5,8}|[a-z]{4,8}(?:-[a-z]{4,8}){3}))(?![\w/@-]|[.,:]\d|\.[a-z])")
DONO = re.compile(r"(?:c[óo]digos?|c[óo]d\b\.?|codes?|passcode|otp)\b(?:(?P<meio>[^\n.!?:=]{0,60}?)(?:\s*[:=]|\s+(?:é|eh|is|são|are|ficou|ser[áa])\b:?))?[\s*\"'“(#]*$", I)  # "código de acesso ao portal: "
DIGITE = re.compile(r"\b(?:digite|insira|enter|type)\s+(?:o\s+|the\s+)?$", I)  # "digite 482913"
USE = re.compile(r"\b(?:use|utilize|informe)\s+(?:o\s+|the\s+)?$", I), re.compile(r"\s+(?:para|como|to|as)\b", I)  # "use 482913 para"
MEDIDA = re.compile(r"\d+[a-z]{1,8}|\d{1,2}h\d\d(?:min)?")
VITRINE = re.compile(r"cupom|cupon|desconto|promo|ganhe|economiz|\boff\b|frete|checkout|carrinho|discount|voucher|reserva|hospedagem|hotel|check-?in|embarque|passagem|\bvoo\b|booking|flight|itinerary", I)
DE_ENTRAR = re.compile(r"verific|seguran|autentic|login|acess|\botp\b|2fa|one[- ]?time|security|(?:sign|log)[- ]?in", I)
PERTO, COMECO = 250, 1500


def sem_codigos(texto, contexto):
    """Só em e-mails que anunciam um código: some o que tem cara de código perto da frase, dos dois lados, ou sozinho na linha."""
    anuncios = [m.span() for m in ANUNCIO.finditer(texto)]
    no_contexto = ANUNCIO.search(contexto) or len(contexto) < 300 and SENHA_NO_ASSUNTO.search(contexto)
    da_conta = ENTRADA.search(contexto) or ENTRADA.search(texto)
    perto = bytearray(len(texto) + 1)
    for de, ate in anuncios + ([(0, COMECO)] if no_contexto else []):
        de, ate = max(0, de - PERTO), min(len(texto), ate + PERTO)
        perto[de:ate] = b"\1" * (ate - de)

    def trocar(m):
        valor, antes, depois = m[0], texto[max(0, m.start() - 80):m.start()], texto[m.end():m.end() + 80]
        so_numeros = not re.search(r"[A-Za-z]", valor)
        vitrine = not so_numeros and VITRINE.search(contexto + antes + depois) and not DE_ENTRAR.search(antes[-40:] + depois[:40])  # cupom ou localizador de reserva
        if DIGITE.search(antes) and not vitrine and (not m["so_letras"] or "-" in valor) or so_numeros and USE[0].search(antes) and USE[1].match(depois):
            return ESCONDIDO
        dono = DONO.search(antes)
        if dono and (re.search(DE_OUTRA_COISA, dono["meio"] or "", I) or dono["meio"] is None and m["so_letras"]):
            dono = None
        if not anuncios and not no_contexto:
            return ESCONDIDO if dono and so_numeros and da_conta else valor  # "Para redefinir a senha, use o botão. (Código 482913)"
        if vitrine:
            return valor
        if dono:
            return ESCONDIDO
        sozinho = not re.search(r"[^\s*#]", antes.rpartition("\n")[2]) and not re.search(r"[^\s*]", depois.partition("\n")[0])
        if m["so_letras"]:
            return ESCONDIDO if sozinho and "-" in valor else valor
        grupos = re.search(r"(?:\d{4} )*$", antes)[0] + valor + re.match(r"(?: \d{4})*", depois)[0]
        varios = re.fullmatch(r"\d{4}(?: \d{4}){2,}", grupos) and len(grupos) != 54  # códigos de backup na mesma linha, e não a chave de uma nota fiscal
        if (so_numeros and not varios and not 3 < len(re.sub(r"\D", "", valor)) < 10 or DATA.fullmatch(valor) or MEDIDA.fullmatch(valor)
                or do_cotidiano(texto, m.start()) or antes.endswith("#") and not sozinho):
            return valor
        return ESCONDIDO if perto[m.start()] or sozinho else valor
    return CODIGO.sub(trocar, texto)


def esconder(texto, contexto=""):
    """`contexto` é a outra parte do mesmo e-mail: para o texto, o assunto; para o assunto, o texto."""
    pix = iter(PIX.findall(texto))
    texto = sem_links(EMBARALHADA.sub(da_embaralhada, CHAVES.sub(ESCONDIDO, PIX.sub("\ue000", texto))), contexto)
    texto = sem_codigos(sem_senhas(CARTAO.sub(do_cartao, texto), contexto), contexto)
    return re.sub("\ue000", lambda m: next(pix, ""), texto)
