const os = require('os');
const { screen, powerMonitor } = require('electron');

function detectHardwareTier() {
  const cpus = os.cpus() || [];
  const cores = cpus.length || 4;
  const totalMemGb = Math.round(os.totalmem() / (1024 ** 3));
  const model = cpus[0]?.model || 'Unknown CPU';
  let refreshRate = 60;
  try {
    const primary = screen.getPrimaryDisplay();
    refreshRate = primary?.displayFrequency || 60;
  } catch {}

  let onBattery = false;
  try {
    onBattery = powerMonitor.isOnBatteryPower();
  } catch {}

  let score = 0;
  if (cores >= 12) score += 4;
  else if (cores >= 8) score += 3;
  else if (cores >= 4) score += 2;
  else score += 1;

  if (totalMemGb >= 24) score += 3;
  else if (totalMemGb >= 12) score += 2;
  else if (totalMemGb >= 8) score += 1;

  if (refreshRate >= 120) score += 2;
  else if (refreshRate >= 90) score += 1;

  if (onBattery) score -= 2;

  let tier = 'balanced';
  if (score >= 8) tier = 'ultra';
  else if (score >= 6) tier = 'high';
  else if (score >= 4) tier = 'balanced';
  else tier = 'lite';

  return {
    tier,
    cpuModel: model.trim(),
    cores,
    totalMemGb,
    refreshRate,
    onBattery
  };
}

module.exports = { detectHardwareTier };
