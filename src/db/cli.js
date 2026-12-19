import { getAllJamaatTimes, setJamaatTime } from './jamaat-schedule.js';

const USAGE = `Usage:
  npm run jamaat -- set jamat <prayer> <time>
  npm run jamaat -- all jamat time

Examples:
  npm run jamaat -- set jamat fajr 5:55AM
  npm run jamaat -- set jamat magrib 6:35PM
  npm run jamaat -- all jamat time`;

/**
 * @param {string[]} args
 * @returns {number} Process exit code
 */
export function runJamaatCli(args) {
  const input = args.join(' ').trim();

  const setMatch = input.match(/^set\s+jamat\s+(\w+)\s+(.+)$/i);
  if (setMatch) {
    return saveJamaatTime(setMatch[1], setMatch[2]);
  }

  if (/^all\s+jamat\s+times?$/i.test(input)) {
    return printJamaatTimes();
  }

  console.error(USAGE);
  return 1;
}

function saveJamaatTime(prayer, time) {
  try {
    const saved = setJamaatTime(prayer, time);
    console.log(`Jamaat time saved: ${saved.prayer} ${saved.formatted}`);
    return 0;
  } catch (error) {
    console.error(error.message);
    return 1;
  }
}

function printJamaatTimes() {
  console.log('Jamaat times:');
  for (const { prayer, formatted } of getAllJamaatTimes()) {
    console.log(`  ${prayer.padEnd(6)} ${formatted}`);
  }

  return 0;
}
