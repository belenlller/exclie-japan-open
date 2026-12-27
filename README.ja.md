# 医療現場の公開された課題に対する、小さな解決例

[English](README.md) · [Español](README.es.md)

日本語はAI翻訳で、継続的に改善しています。

日本の企業や医療機関の方々は、日々の課題を公開の場で率直に紹介されています。このリポジトリでは、課題を一つずつ取り上げ、実際に動かしたり、
コードを読んで変更したりできる形で、解決の一例を示します。動作はログインせずにご覧いただけます：<https://jp.exclie.com/demo-soluciones/ja>

**データはすべて架空です。本デモは医療機器ではなく、臨床では使用できません。**

| | 課題 | デモの内容 | 動作環境 |
|---|---|---|---|
| [datos-unidos](datos-unidos/README.ja.md) | 番号の打ち間違いで、検査が別の人の記録に入る | 装置が患者情報を受信し、自動で判断できない場合は人が確認 | Node.js、Python、PHP |
| [cobros](cobros/README.ja.md) | 請求のために同じ検査を再入力する | 入力は一度だけ。月末の締めは事前に確認 | PHP |
| [mudanza](mudanza/README.ja.md) | 新しいシステムへの移行が途中で止まる | 中断した箇所から再開し、レコードと画像を1件ずつ照合 | Python |
| [avisos](avisos/README.ja.md) | モニタのアラームが鳴りすぎる | 誰を呼ぶかは固定のルールで決定。文章の作成は、AIの代わりに模擬プログラムが担当 | Node.js |
| [ia-sin-esperas](ia-sin-esperas/README.ja.md) | AIの回答が始まるまで待たされる | 資料を質問の前に準備し、回答の根拠も表示 | Python |
| [llenar-bien](llenar-bien/README.ja.md) | 急いで入力すると、誤りや空欄が生じやすい | わかっている情報は表示済みで、確認だけを行う。普段と違う値は、その場で確認を求める。人による検証はまだ行っていない | Node.js、PHP |
| [todos-conectados](todos-conectados/README.ja.md) | 会社ごとにシステムが異なり、データをやり取りしにくい | 各社は今のシステムを使い続け、自社用のファイルを使う小さな接続プログラムを動かす。停止した会社があっても、遅れるのはその会社が送受信する分だけ。架空の会社を使い、1台のコンピューターで試験した | Node.js、PHP |

フォルダーはそれぞれ独立しています。必要なものだけをコピーしてお使いください。各フォルダーに、実行方法、測定結果、**できないこと**を記載しています。

![7つのデモ](screenshots/indice-ja.png)

## 動画で見る

[日本の企業や公的機関の公開記事を読んで、提案を形にしました（13分）](https://youtu.be/m_-XPOHfBLo)

日本の企業や公的機関が公開している課題と、それをもとにした六つの提案を、AIアバターがご紹介します。デモのデータは架空のものです。登場する企業や団体は、エクスクリエの顧客ではなく、取引や提携の関係もありません。この動画のアバター、アニメーション、音声は、AIで生成しています。

[datos-unidos 6:58](https://youtu.be/m_-XPOHfBLo?t=418) · [cobros 7:31](https://youtu.be/m_-XPOHfBLo?t=451) · [mudanza 7:48](https://youtu.be/m_-XPOHfBLo?t=468) · [avisos 8:04](https://youtu.be/m_-XPOHfBLo?t=484) · [ia-sin-esperas 8:26](https://youtu.be/m_-XPOHfBLo?t=506) · [llenar-bien 8:52](https://youtu.be/m_-XPOHfBLo?t=532) · [todos-conectados 9:16](https://youtu.be/m_-XPOHfBLo?t=556)

[開発者の自己紹介（90秒）](https://youtu.be/TRpV-c-1soM)・[開発者のプロフィール](https://exclie.com/jp/gustavo/)

## 模擬病院

架空の病院を舞台に、CT、MR、マンモグラフィ、超音波の模擬装置と画像サーバーが、架空の患者情報と公開されている画像を実際のDICOM通信でやり取りします。
通常の流れに加え、サーバーの停止、患者番号の打ち間違い、二重送信、未登録の装置からの接続という4つのトラブルを試せます。
照合できる氏名は、現在ローマ字のみです。漢字・カナの氏名は、まだ照合できません。コードは
[放射線部門向けシステムのリポジトリ](https://github.com/belenlller/exclierad-open/tree/main/tools/nodos-dicom)にあります。

## 作成者

Gustavo Morales（グスタボ・モラレス）。メキシコのエンジニアで、病院向けシステムに携わっています。日本で暮らし、働くことを希望しています。
日本の現場について、まだ学ぶべきことが多くあります。お気づきの点をお知らせいただければ幸いです。

システム本体もAGPL-3.0で公開しています：
[電子カルテ](https://github.com/belenlller/exclie-expediente-open)・
[クリニック向けシステム](https://github.com/belenlller/exclie-his-open)・
[病院向けシステム](https://github.com/belenlller/exclie-hospital-open)・
[放射線部門向けシステム](https://github.com/belenlller/exclierad-open)・
[臨床検査向けシステム](https://github.com/belenlller/exclielis-open)

## ライセンス

このリポジトリのコードはApache 2.0で公開しています。ライセンスの条件に従い、ライセンス料なしで使用、変更、共有ができます。実際の導入には、十分な検証と関係法令の確認に加え、作業時間、関係者間の合意、データの適切な取り扱いが必要です。
「Exclie」の名称とロゴは許諾の対象外です。
