const oilPriceEl = document.getElementById("oil-price");
const gasPriceEl = document.getElementById("gas-price");
const oilDateEl = document.getElementById("oil-date");
const gasDateEl = document.getElementById("gas-date");
const statusEl = document.getElementById("status");
const countdownEl = document.getElementById("countdown");
const oilChartCanvas = document.getElementById("oil-chart");
const gasChartCanvas = document.getElementById("gas-chart");

const REFRESH_SECONDS = 60 * 60;
let secondsRemaining = REFRESH_SECONDS;
let oilChart;
let gasChart;

function formatCountdown(totalSeconds) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours}h ${minutes}m ${seconds}s`;
}

function formatNumber(value) {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value);
}

function formatDate(value) {
  // Supports daily (YYYY-MM-DD) and weekly (YYYY-MM-DD) period values from EIA.
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(date);
}

function toChartPoints(history) {
  return {
    labels: history.map((point) => formatDate(point.period)),
    values: history.map((point) => point.value)
  };
}

function createTrendChart(canvas, color, dataPoints) {
  return new Chart(canvas, {
    type: "line",
    data: {
      labels: dataPoints.labels,
      datasets: [
        {
          data: dataPoints.values,
          borderColor: color,
          borderWidth: 2,
          pointRadius: 0,
          tension: 0.22,
          fill: true,
          backgroundColor: `${color}22`
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          callbacks: {
            label(item) {
              return `$${formatNumber(item.parsed.y)}`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: {
            color: "rgba(26, 39, 56, 0.08)"
          },
          ticks: {
            maxTicksLimit: 5
          }
        },
        y: {
          grid: {
            color: "rgba(26, 39, 56, 0.08)"
          },
          ticks: {
            callback(value) {
              return `$${formatNumber(value)}`;
            }
          }
        }
      }
    }
  });
}

function upsertTrendChart(existingChart, canvas, color, history) {
  const points = toChartPoints(history);

  if (!existingChart) {
    return createTrendChart(canvas, color, points);
  }

  existingChart.data.labels = points.labels;
  existingChart.data.datasets[0].data = points.values;
  existingChart.update();
  return existingChart;
}

async function loadPrices() {
  statusEl.textContent = "Refreshing prices...";

  try {
    const response = await fetch("/api/prices", { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`Request failed with ${response.status}`);
    }

    const data = await response.json();
    const oil = data.prices.oil;
    const gasoline = data.prices.gasoline;

    oilPriceEl.textContent = `$${formatNumber(oil.value)} / bbl`;
    gasPriceEl.textContent = `$${formatNumber(gasoline.value)} / gal`;

    oilDateEl.textContent = `Date: ${formatDate(oil.period)}`;
    gasDateEl.textContent = `Date: ${formatDate(gasoline.period)}`;

    oilChart = upsertTrendChart(oilChart, oilChartCanvas, "#154c79", oil.history);
    gasChart = upsertTrendChart(gasChart, gasChartCanvas, "#a0342a", gasoline.history);

    const updated = new Date(data.updatedAt);
    const freshnessLabel = data.stale ? "cached" : "live";
    statusEl.textContent = `Last updated ${updated.toLocaleTimeString()} (${freshnessLabel}) | Trend starts ${formatDate(data.historyStartDate)}`;
    secondsRemaining = REFRESH_SECONDS;
  } catch (error) {
    statusEl.textContent = "Could not load latest prices. Retrying automatically.";
    console.error(error);
  }
}

setInterval(() => {
  secondsRemaining = Math.max(0, secondsRemaining - 1);
  countdownEl.textContent = `Next update in ${formatCountdown(secondsRemaining)}`;
}, 1000);

setInterval(() => {
  loadPrices();
}, REFRESH_SECONDS * 1000);

loadPrices();
