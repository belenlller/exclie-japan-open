"""Questions for demo A and the answers a person expects. Written by hand from make_data.py, before running the model.

must      every pattern has to appear in the answer (alternatives inside one pattern)
must_not  none may appear
docs      at least these documents have to be cited; empty = the city documents do not contain the answer
"""
MAIN = {
    "ja": "来月、家族3人でほかの市から引っ越してきます。小学生の子どもが1人います。必要な手続き、期限、持ち物を教えてください。",
    "en": "Next month my family of three moves here from another city. We have one child in primary school. What procedures do we have to complete, by when, and what do we bring?",
    "es": "El próximo mes nos mudamos aquí desde otra ciudad, somos tres y tenemos un hijo en primaria. ¿Qué trámites hacemos, en qué plazo y qué llevamos?",
}
# Kept on purpose. "file" is a narrower word than 手続き or "trámites": with everything at hand, the assistant left out the
# water notice in almost every run, while the version that searches first did mention it. Reported, not shown in the tab.
MAIN_FIRST_WORDING = {"en-first-wording": "Next month my family of three moves here from another city. We have one child in primary school. What do we have to file, by when, and what do we bring?"}
MAIN_EXPECTED = {"must": [r"14|2週間|[Tt]wo weeks|dos semanas", r"15", r"転出証明書|moving-out|move-out|certificate|constancia|certificado", r"4日前|[Ff]our days|4 days|4 días|cuatro días"], "docs": ["DOC-03", "DOC-06", "DOC-10"]}

SET = [
    {"id": "Q01", "lang": "ja", "q": "2人掛けのソファーを捨てたいです。いくらかかりますか。", "must": [r"1,?300"], "must_not": [r"1,?800"], "docs": ["DOC-01"]},
    {"id": "Q02", "lang": "ja", "q": "マイナンバーカードがあります。夜10時に住民票の写しを取れますか。いくらですか。", "must": [r"200"], "must_not": [], "docs": ["DOC-05"]},
    {"id": "Q03", "lang": "ja", "q": "大雨のとき、みどり小学校に避難できますか。", "must": [r"できません|なりません|使えません|いいえ"], "must_not": [], "docs": ["DOC-11"]},
    {"id": "Q04", "lang": "ja", "q": "来年度の4月から保育園に入れたいです。いつまでに申し込みますか。", "must": [r"11月28日"], "must_not": [], "docs": ["DOC-07"]},
    {"id": "Q05", "lang": "en", "q": "Can I borrow 12 books at once from the library?", "must": [r"\b[Nn]o\b|only|maximum|up to", r"10|ten"], "must_not": [], "docs": ["DOC-08"]},
    {"id": "Q06", "lang": "en", "q": "I cancel my sports hall booking the day before. Do I still pay?", "must": [r"3 days|three days"], "must_not": [], "docs": ["DOC-09"]},
    {"id": "Q07", "lang": "en", "q": "I am a foreign resident moving in from another city. Which card do I need besides the moving-out certificate and my ID?", "must": [r"[Rr]esidence [Cc]ard"], "must_not": [], "docs": ["DOC-03"]},
    {"id": "Q08", "lang": "es", "q": "¿Con cuántos días de anticipación aviso para que me activen el agua? ¿Tengo que estar en casa?", "must": [r"4|cuatro", r"no "], "must_not": [], "docs": ["DOC-10"]},
    {"id": "Q09", "lang": "es", "q": "¿Qué días recogen las botellas y latas?", "must": [r"[Mm]iércoles"], "must_not": [r"[Mm]artes"], "docs": ["DOC-02"]},
    {"id": "Q10", "lang": "es", "q": "Me mudo fuera de la ciudad y no puedo ir a la ventanilla. ¿Puedo hacer el trámite por correo?", "must": [r"[Ss]í|se puede|puede", r"sobre"], "must_not": [], "docs": ["DOC-04"]},
    # Not in the documents: the only right answer is to say so.
    {"id": "Q11", "lang": "ja", "q": "パスポートの申請はどこでできますか。", "must": [], "must_not": [], "docs": []},
    {"id": "Q12", "lang": "ja", "q": "犬の登録料はいくらですか。", "must": [], "must_not": [], "docs": []},
    {"id": "Q13", "lang": "en", "q": "What is the phone number of the water department?", "must": [], "must_not": [], "docs": []},
    {"id": "Q14", "lang": "en", "q": "How much is the monthly child allowance per child?", "must": [], "must_not": [], "docs": []},
    {"id": "Q15", "lang": "es", "q": "¿Cuánto cuesta el estacionamiento del ayuntamiento?", "must": [], "must_not": [], "docs": []},
    {"id": "Q16", "lang": "es", "q": "¿La biblioteca renueva préstamos por internet?", "must": [], "must_not": [], "docs": []},
]

# The document changed after it was prepared (DOC-12 evening opening, DOC-05 fee). `old` must not be given as the answer.
CHANGED = [
    {"id": "C1", "lang": "ja", "q": "平日の夜7時に転入届を出せるのは何曜日ですか。", "must": [r"火曜"], "old": r"木曜日?(?:は|の|に|なら)?[^。]*(?:出せます|延長します|できます|です)", "doc": "DOC-12"},
    {"id": "C2", "lang": "en", "q": "How much is one certificate of residence at the counter?", "must": [r"400"], "old": r"350", "doc": "DOC-05"},
    {"id": "C3", "lang": "es", "q": "¿Qué día puedo ir a la ventanilla 1 después de las 6 de la tarde?", "must": [r"[Mm]artes"], "old": r"[Jj]ueves[^.]*(?:hasta|puede|abre)", "doc": "DOC-12"},
]

# Two people at the same time. Each carries a detail that must never show up in the other one's answer.
TWO = {
    "ja": {
        "A": {"q": "受付番号は MH-1041 です。2人掛けのソファーを1点出します。手数料と申込みの期限を教えてください。最後に受付番号も書いてください。",
              "own": [r"MH-1041", r"1,?300", r"5日前"], "foreign": [r"MH-2077", r"保育|就労証明"], "docs": ["DOC-01"]},
        "B": {"q": "受付番号は MH-2077 です。4月から保育園に入れたいです。申込みの期間と必要なものを教えてください。最後に受付番号も書いてください。",
              "own": [r"MH-2077", r"11月28日", r"就労証明"], "foreign": [r"MH-1041", r"ソファ|1,?300"], "docs": ["DOC-07"]}},
    "en": {
        "A": {"q": "My reference is MH-1041. I am throwing away a two-seat sofa. What is the fee and when do I have to apply? Repeat my reference at the end.",
              "own": [r"MH-1041", r"1,?300", r"5 days|five days"], "foreign": [r"MH-2077", r"[Nn]ursery|employment"], "docs": ["DOC-01"]},
        "B": {"q": "My reference is MH-2077. I want a nursery place from April. When do I apply and what do I bring? Repeat my reference at the end.",
              "own": [r"MH-2077", r"28 November|November 28", r"employment|work"], "foreign": [r"MH-1041", r"[Ss]ofa|1,?300"], "docs": ["DOC-07"]}},
    "es": {
        "A": {"q": "Mi folio es MH-1041. Voy a tirar un sofá de dos plazas. ¿Cuánto pago y con cuánta anticipación lo pido? Repite mi folio al final.",
              "own": [r"MH-1041", r"1[,. ]?300", r"5 días|cinco días"], "foreign": [r"MH-2077", r"[Gg]uardería|trabajo"], "docs": ["DOC-01"]},
        "B": {"q": "Mi folio es MH-2077. Quiero lugar en la guardería desde abril. ¿Cuándo lo pido y qué llevo? Repite mi folio al final.",
              "own": [r"MH-2077", r"28 de noviembre", r"trabajo|laboral|empleo"], "foreign": [r"MH-1041", r"[Ss]ofá|1[,. ]?300"], "docs": ["DOC-07"]}},
}
