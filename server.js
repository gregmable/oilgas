const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const EIA_API_KEY = process.env.EIA_API_KEY || "DEMO_KEY";
const HISTORY_START_DATE = "2026-03-15";
const HISTORY_LENGTH = 400;
const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedPayload = null;
let cachedAt = 0;

const SERIES = {
  oil: {
    id: "PET.RWTC.D",
    fredId: "DCOILWTICO",
    label: "WTI Crude Oil Spot Price",
    unit: "USD per barrel"
  },
  gasoline: {
    id: "PET.EMM_EPMRR_PTE_NUS_DPG.W",
    fredId: "GASREGW",
    label: "U.S. Regular Reformulated Gasoline Retail Price",
    unit: "USD per gallon"
  }
};

async function fetchSeries(seriesId) {
  const url = `https://api.eia.gov/v2/seriesid/${seriesId}?api_key=${EIA_API_KEY}&length=${HISTORY_LENGTH}`;
  const response = await fetch(url, {
    headers: {
      Accept: "application/json"
    }
  });

  if (!response.ok) {
    throw new Error(`EIA request failed for ${seriesId}: ${response.status}`);
  }

  const payload = await response.json();
  const rows = payload?.response?.data;

  if (!rows || !Array.isArray(rows) || rows.length === 0) {
    throw new Error(`No data returned for ${seriesId}`);
  }

  const history = rows
    .map((row) => ({
      period: row.period,
      value: Number(row.value)
    }))
    .filter((row) => row.period >= HISTORY_START_DATE)
    .sort((a, b) => a.period.localeCompare(b.period));

  if (history.length === 0) {
    throw new Error(`No historical data from ${HISTORY_START_DATE} for ${seriesId}`);
  }

  const latest = history[history.length - 1];

  return {
    period: latest.period,
    value: latest.value,
    history
  };
}

async function fetchSeriesFromFred(fredId) {
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${fredId}`;
  const response = await fetch(url, {
    headers: {
      Accept: "text/csv"
    }
  });

  if (!response.ok) {
    throw new Error(`FRED request failed for ${fredId}: ${response.status}`);
  }

  const csv = await response.text();
  const lines = csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length <= 1) {
    throw new Error(`No FRED data returned for ${fredId}`);
  }

  const history = lines
    .slice(1)
    .map((line) => {
      const fields = line.split(",");
      const period = fields[0];
      const value = Number(fields[1]);

      return {
        period,
        value
      };
    })
    .filter((row) => row.period && Number.isFinite(row.value))
    .filter((row) => row.period >= HISTORY_START_DATE)
    .sort((a, b) => a.period.localeCompare(b.period));

  if (history.length === 0) {
    throw new Error(`No FRED historical data from ${HISTORY_START_DATE} for ${fredId}`);
  }

  const latest = history[history.length - 1];
  return {
    period: latest.period,
    value: latest.value,
    history
  };
}

app.use(express.static(path.join(__dirname, "public")));

app.get("/api/prices", async (_req, res) => {
  const now = Date.now();
  if (cachedPayload && now - cachedAt < CACHE_TTL_MS) {
    return res.json(cachedPayload);
  }

  try {
    let oilData;
    let gasData;
    let source = "U.S. Energy Information Administration (EIA)";

    try {
      [oilData, gasData] = await Promise.all([
        fetchSeries(SERIES.oil.id),
        fetchSeries(SERIES.gasoline.id)
      ]);
    } catch (primaryError) {
      [oilData, gasData] = await Promise.all([
        fetchSeriesFromFred(SERIES.oil.fredId),
        fetchSeriesFromFred(SERIES.gasoline.fredId)
      ]);
      source = "FRED (fallback after EIA limit/error)";
      console.warn(
        `EIA request failed, using FRED fallback: ${
          primaryError instanceof Error ? primaryError.message : "Unknown error"
        }`
      );
    }

    const payload = {
      updatedAt: new Date().toISOString(),
      source,
      historyStartDate: HISTORY_START_DATE,
      stale: false,
      prices: {
        oil: {
          ...SERIES.oil,
          ...oilData
        },
        gasoline: {
          ...SERIES.gasoline,
          ...gasData
        }
      }
    };

    cachedPayload = payload;
    cachedAt = now;
    res.json(payload);
  } catch (error) {
    if (cachedPayload) {
      return res.json({
        ...cachedPayload,
        stale: true,
        staleReason: error instanceof Error ? error.message : "Unknown error"
      });
    }

    res.status(500).json({
      message: "Unable to retrieve latest prices right now.",
      details: error instanceof Error ? error.message : "Unknown error"
    });
  }
});

app.listen(PORT, () => {
  console.log(`Oil and gasoline price app running on http://localhost:${PORT}`);
});
