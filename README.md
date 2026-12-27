# Small working answers to problems healthcare teams described in public

[日本語](README.ja.md) · [Español](README.es.md)

Teams in Japan have written openly about the problems they face every day. Each folder here takes one of those problems and
answers it with something you can run, read and change. See them working, without signing in: <https://jp.exclie.com/demo-soluciones/en>

**All data is invented. This is not a medical device and it is not for clinical use.**

| | Problem | What the demonstration shows | Runs with |
|---|---|---|---|
| [datos-unidos](datos-unidos/) | A mistyped number puts an exam in somebody else's record | The scanner receives the patient's data; doubts go to a person | Node.js, Python, PHP |
| [cobros](cobros/) | The same exam is typed again to invoice it | It is typed once, and the month end is rehearsed | PHP |
| [mudanza](mudanza/) | A move to a new system stops halfway | It continues where it was, and every row and image is checked | Python |
| [avisos](avisos/) | Monitors ring for everything | Fixed rules decide who is called; a simulated writer stands in for the AI that would write the note | Node.js |
| [ia-sin-esperas](ia-sin-esperas/) | People wait for the AI to start answering | The documents are ready before the question, and the answer shows its source | Python |
| [llenar-bien](llenar-bien/) | In a hurry it is easy to type something wrong or leave it blank | What is already known is there to confirm, and an unusual value is questioned at once. Not tried with people yet | Node.js, PHP |
| [todos-conectados](todos-conectados/) | Systems from different companies do not talk to each other, and one that stops can hold up the rest | Each company keeps its system and runs a small connecting program with its own file. One that stops delays only its own messages. Tried on a single computer with invented companies | Node.js, PHP |

Each folder is independent: copy only the one you need. Each one says how to run it, what was measured and what it does **not** do.

![The seven demonstrations](screenshots/indice-en.png)

## Video

[I read what companies and public bodies in Japan have published, and turned it into proposals](https://youtu.be/m_-XPOHfBLo) (13 min, in Japanese).
The demo data is fictitious. The organisations mentioned are not Exclie customers, and there is no business relationship or
partnership with them. The avatar, the animation and the voice were generated with AI.

[datos-unidos 6:58](https://youtu.be/m_-XPOHfBLo?t=418) · [cobros 7:31](https://youtu.be/m_-XPOHfBLo?t=451) · [mudanza 7:48](https://youtu.be/m_-XPOHfBLo?t=468) · [avisos 8:04](https://youtu.be/m_-XPOHfBLo?t=484) · [ia-sin-esperas 8:26](https://youtu.be/m_-XPOHfBLo?t=506) · [llenar-bien 8:52](https://youtu.be/m_-XPOHfBLo?t=532) · [todos-conectados 9:16](https://youtu.be/m_-XPOHfBLo?t=556)

[The developer introduces himself](https://youtu.be/TRpV-c-1soM) (90 seconds, in Japanese) · [About the developer](https://exclie.com/gustavo) (in Spanish)

## A simulated hospital

In an invented hospital, simulated CT, MR, mammography and ultrasound machines and an image server exchange exams over real DICOM
messages. The patients are invented and the images come from public collections. Besides a normal day, it can try four problems: the
server stops, a patient number is mistyped, an exam is sent twice, and an unregistered machine tries to connect. Name matching
currently works only with Latin letters. Names in kanji or kana are not compared yet. The code is in the
[radiology repository](https://github.com/belenlller/exclierad-open/tree/main/tools/nodos-dicom).

## Who made this

Gustavo Morales, an engineer from Mexico who works on hospital systems and would like to live and work in Japan. These are
proposals, made with respect by someone who still has much to learn about how things work there. Corrections are welcome.

The full systems are open too, under AGPL-3.0:
[medical record](https://github.com/belenlller/exclie-expediente-open) ·
[clinic](https://github.com/belenlller/exclie-his-open) ·
[hospital](https://github.com/belenlller/exclie-hospital-open) ·
[radiology](https://github.com/belenlller/exclierad-open) ·
[laboratory](https://github.com/belenlller/exclielis-open)

## License

The code in this repository is under Apache 2.0: use it, change it and share it under its terms, with no license fee. Putting it to
work still takes proper testing, a review of the applicable laws, people's time, agreements and care of the data. The name and logo "Exclie" are not included.
