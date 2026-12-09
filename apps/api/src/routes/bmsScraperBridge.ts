/**
 * Runtime Node bridge to ShowScout's modular Python 14-district BMS scraper (`kerala-movie-comparison/bms_scraper`).
 * Gracefully degrades to null when executed in non-Node runtimes (e.g., Cloudflare Workers).
 */
export async function runPythonScraperCli(args: string[]): Promise<any | null> {
  if (typeof process === 'undefined' || !process.versions?.node) {
    return null;
  }
  try {
    const [{ execFile }, { promisify }, pathMod, fsMod] = await Promise.all([
      import('node:child_process'),
      import('node:util'),
      import('node:path'),
      import('node:fs'),
    ]);
    const execFileAsync = promisify(execFile);
    const scraperDir = pathMod.resolve(process.cwd(), 'kerala-movie-comparison', 'bms_scraper');
    const pyExe =
      process.platform === 'win32'
        ? pathMod.join(scraperDir, '.venv', 'Scripts', 'python.exe')
        : pathMod.join(scraperDir, '.venv', 'bin', 'python');

    if (!fsMod.existsSync(pyExe)) return null;

    const { stdout } = await execFileAsync(pyExe, ['-m', 'bms_scraper.cli', ...args], {
      cwd: scraperDir,
      timeout: 240_000,
      maxBuffer: 12 * 1024 * 1024,
    });
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}

export async function getPythonScraperHealth(): Promise<any | null> {
  return runPythonScraperCli(['status', '--json']);
}

export async function getPythonScraperLogs(): Promise<{ jobs: any[]; errors: any[] } | null> {
  const health = await getPythonScraperHealth();
  if (!health) return null;
  return {
    jobs: health.recentJobs ?? [],
    errors: health.recentErrors ?? [],
  };
}

export async function getBmsDistrictBrowse(district: string, date?: string): Promise<any | null> {
  const args = ['browse', '--district', district, '--json'];
  if (date) args.push('--date', date);
  return runPythonScraperCli(args);
}
