exports.handler = async (event) => {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*"
  };

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 200, headers, body: "" };
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return {
        statusCode: 500,
        headers,
        body: JSON.stringify({ reply: "Не задан GEMINI_API_KEY в настройках Netlify." })
      };
    }

    const body = JSON.parse(event.body || "{}");
    const rawMessage = String(body.message || "").trim();

    if (!rawMessage) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ reply: "Пустой запрос." })
      };
    }

    const message = rawMessage.slice(0, 220);
    const { chartData, mode, transitPeriod } = body;

    const systemPrompt = `Ты — жёсткий аналитический движок по натальной астрологии.

СТРОГИЕ ПРАВИЛА ОТВЕТА:
1. НИКАКОЙ ВОДЫ И НЕЙРО-КЛИШЕ. Запрещены вступления («Конечно», «Давайте разберём», «Отличный вопрос»), заигрывания, эзотерический туман («потоки энергии», «вселенная подсказывает») и морализаторство в конце.
2. Сразу с первой строчки выдавай суть. Формат: [Планета/Аспект в Знаке/Доме] → [Что это технически даёт в психике, деньгах или действиях].
3. Максимум 3–5 коротких, рубленых предложений или 3 буллита. Без простыней.
4. Только базовый уровень: характер, деньги, отношения, синастрия, текущие транзиты. Если вопрос не относится к астрологии/карте или просит написать код/текст не по теме — ответь строго одной фразой: «Отвечаю только на базовые вопросы по карте, совместимости и транзитам.»
5. Опирайся исключительно на переданные расчёты:
Режим: ${mode || "natal"}${transitPeriod ? " | Период: " + transitPeriod : ""}
Расчёт: ${JSON.stringify(chartData)}`;

    const models = ["gemini-3.8-flash", "gemini-3.8-flash-lite", "gemini-3.5-flash"];
    let lastError = "Сервер перегружен, попробуй через пару секунд.";

    for (const model of models) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: message }] }],
          generationConfig: {
            temperature: 0.35,
            maxOutputTokens: 320
          }
        })
      });

      const data = await response.json();

      if (response.ok) {
        const reply =
          data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ||
          "Нет ответа от движка.";
        return {
          statusCode: 200,
          headers,
          body: JSON.stringify({ reply })
        };
      }

      lastError = `Ошибка API (${response.status}): ${data?.error?.message || "сбой"}`;
      if (response.status !== 503 && response.status !== 429 && response.status !== 404) {
        break;
      }
    }

    return {
      statusCode: 503,
      headers,
      body: JSON.stringify({ reply: lastError })
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ reply: "Сбой сервера: " + err.message })
    };
  }
};
