const Astronomy = require("astronomy-engine");

const SIGNS = [
  "Овен", "Телец", "Близнецы", "Рак", "Лев", "Дева",
  "Весы", "Скорпион", "Стрелец", "Козерог", "Водолей", "Рыбы"
];

function degToSign(lon) {
  const norm = ((lon % 360) + 360) % 360;
  const signIdx = Math.floor(norm / 30);
  const deg = Math.floor(norm % 30);
  const min = Math.floor(((norm % 30) - deg) * 60);
  return {
    longitude: Number(norm.toFixed(2)),
    sign: SIGNS[signIdx],
    signIndex: signIdx,
    degree: deg,
    minute: min,
    formatted: `${SIGNS[signIdx]} ${deg}°${String(min).padStart(2, "0")}'`
  };
}

function calcHousesAndAsc(date, lat, lon) {
  const gmst = Astronomy.SiderealTime(date);
  const lst = ((gmst + lon / 15) % 24 + 24) % 24;
  const ramc = (lst * 15) * Math.PI / 180;
  const eps = 23.4392911 * Math.PI / 180;
  const phi = lat * Math.PI / 180;

  let mc = Math.atan2(Math.sin(ramc), Math.cos(ramc) * Math.cos(eps)) * 180 / Math.PI;
  mc = ((mc % 360) + 360) % 360;

  const y = -Math.cos(ramc);
  const x = Math.sin(ramc) * Math.cos(eps) + Math.tan(phi) * Math.sin(eps);
  let asc = Math.atan2(y, x) * 180 / Math.PI;
  asc = ((asc % 360) + 360) % 360;

  const cusps = [];
  for (let i = 0; i < 12; i++) {
    cusps.push(((asc + i * 30) % 360 + 360) % 360);
  }
  return { asc, mc, cusps };
}

function getHouseNumber(planetLon, ascLon) {
  const diff = ((planetLon - ascLon) % 360 + 360) % 360;
  return Math.floor(diff / 30) + 1;
}

function calcAspects(planets) {
  const ASPECTS = [
    { name: "Соединение", angle: 0, orb: 7 },
    { name: "Секстиль", angle: 60, orb: 5 },
    { name: "Квадрат", angle: 90, orb: 6 },
    { name: "Трин", angle: 120, orb: 6 },
    { name: "Оппозиция", angle: 180, orb: 7 }
  ];
  const result = [];
  for (let i = 0; i < planets.length; i++) {
    for (let j = i + 1; j < planets.length; j++) {
      let diff = Math.abs(planets[i].longitude - planets[j].longitude);
      if (diff > 180) diff = 360 - diff;
      for (const asp of ASPECTS) {
        const delta = Math.abs(diff - asp.angle);
        if (delta <= asp.orb) {
          result.push({
            p1: planets[i].name,
            p2: planets[j].name,
            aspect: asp.name,
            orb: Number(delta.toFixed(1))
          });
        }
      }
    }
  }
  return result;
}

async function geocodeCity(city) {
  if (!city) return { lat: 55.7558, lon: 37.6173, tzOffset: 3, resolved: "Москва" };
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(city)}`;
    const res = await fetch(url, { headers: { "User-Agent": "AstroKnownTMA/1.0" } });
    const data = await res.json();
    if (data && data[0]) {
      const lat = parseFloat(data[0].lat);
      const lon = parseFloat(data[0].lon);
      const tzOffset = Math.round(lon / 15);
      return { lat, lon, tzOffset, resolved: data[0].display_name.split(",")[0] };
    }
  } catch (e) {}
  return { lat: 55.7558, lon: 37.6173, tzOffset: 3, resolved: city };
}

async function calculateSingleChart({ name, date, time, city }) {
  const geo = await geocodeCity(city);
  const [year, month, day] = (date || "1995-05-15").split("-").map(Number);
  const [hour, minute] = (time || "12:00").split(":").map(Number);

  const utcMillis = Date.UTC(year, month - 1, day, hour - geo.tzOffset, minute, 0);
  const astroDate = new Date(utcMillis);

  const bodies = [
    { key: "Sun", name: "Солнце" },
    { key: "Moon", name: "Луна" },
    { key: "Mercury", name: "Меркурий" },
    { key: "Venus", name: "Венера" },
    { key: "Mars", name: "Марс" },
    { key: "Jupiter", name: "Юпитер" },
    { key: "Saturn", name: "Сатурн" },
    { key: "Uranus", name: "Уран" },
    { key: "Neptune", name: "Нептун" },
    { key: "Pluto", name: "Плутон" }
  ];

  const { asc, mc } = calcHousesAndAsc(astroDate, geo.lat, geo.lon);

  const planets = bodies.map((b) => {
    const vec = Astronomy.GeoVector(b.key, astroDate, true);
    const ecl = Astronomy.Ecliptic(vec);
    const pos = degToSign(ecl.elon);
    return {
      name: b.name,
      ...pos,
      house: getHouseNumber(pos.longitude, asc)
    };
  });

  const aspects = calcAspects(planets);

  return {
    name: name || "Карта",
    input: { date, time: time || "12:00", city: geo.resolved },
    ascendant: degToSign(asc),
    mc: degToSign(mc),
    planets,
    aspects
  };
}

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 200, headers: { "Access-Control-Allow-Origin": "*" }, body: "" };
  }
  try {
    const body = JSON.parse(event.body || "{}");
    if (body.mode === "synastry" && body.person1 && body.person2) {
      const chart1 = await calculateSingleChart(body.person1);
      const chart2 = await calculateSingleChart(body.person2);
      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify({ chart1, chart2 })
      };
    }
    const chart = await calculateSingleChart(body);
    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ chart })
    };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};
