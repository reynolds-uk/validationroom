// Setup advice that fits the machine. Kept apart so doctor, start and the
// preflight can all use it.

/** How to get Docker going on this machine: installed but stopped, or not installed. */
export function dockerFix(installed: boolean, platform: NodeJS.Platform): string {
  if (installed) {
    return platform === "linux"
      ? "Docker is installed but not running. Start it: sudo systemctl start docker"
      : "Docker is installed but not running. Open Docker Desktop (or OrbStack) and wait until it says it's running.";
  }
  if (platform === "darwin") {
    return "Install OrbStack (brew install orbstack) or Docker Desktop (https://docs.docker.com/desktop/setup/install/mac-install/), then open it. Local Supabase runs in Docker.";
  }
  if (platform === "win32") {
    return "Install Docker Desktop (https://docs.docker.com/desktop/setup/install/windows-install/), then open it. Local Supabase runs in Docker.";
  }
  return "Install Docker Engine (https://docs.docker.com/engine/install/) and start it. Local Supabase runs in Docker.";
}

/** How to install the Supabase CLI on this machine. */
export function supabaseCliFix(platform: NodeJS.Platform): string {
  if (platform === "win32") {
    return "Install it with Scoop: scoop bucket add supabase https://github.com/supabase/scoop-bucket.git, then scoop install supabase";
  }
  return platform === "darwin"
    ? "Install it: brew install supabase/tap/supabase"
    : "Install it with Homebrew (brew install supabase/tap/supabase), or see https://supabase.com/docs/guides/local-development/cli/getting-started";
}
