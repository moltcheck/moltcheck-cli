#!/usr/bin/env node

const API_BASE = 'https://moltcheck.com/api/v1';

const COLORS = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  gray: '\x1b[90m',
  bold: '\x1b[1m'
};

const GRADES = {
  A: `${COLORS.green}${COLORS.bold}A${COLORS.reset}`,
  B: `${COLORS.green}B${COLORS.reset}`,
  C: `${COLORS.yellow}C${COLORS.reset}`,
  D: `${COLORS.yellow}D${COLORS.reset}`,
  F: `${COLORS.red}${COLORS.bold}F${COLORS.reset}`
};

const SEVERITY = {
  critical: `${COLORS.red}CRITICAL${COLORS.reset}`,
  high: `${COLORS.red}HIGH${COLORS.reset}`,
  medium: `${COLORS.yellow}MEDIUM${COLORS.reset}`,
  low: `${COLORS.blue}LOW${COLORS.reset}`
};

// SECURITY: Validate URL input
function validateUrl(input) {
  // If it's a full URL, validate it
  if (input.startsWith('http://') || input.startsWith('https://')) {
    try {
      const parsed = new URL(input);
      if (parsed.hostname !== 'github.com') {
        return { valid: false, error: 'Only GitHub URLs are supported' };
      }
      return { valid: true, url: input };
    } catch {
      return { valid: false, error: 'Invalid URL format' };
    }
  }
  
  // If it's a short form (owner/repo), validate characters
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(input)) {
    return { valid: false, error: 'Invalid repository format. Use: owner/repo' };
  }
  
  return { valid: true, url: `https://github.com/${input}` };
}

async function scan(url, options = {}) {
  const headers = { 'Content-Type': 'application/json' };
  
  if (options.apiKey || process.env.MOLTCHECK_API_KEY) {
    headers['Authorization'] = `Bearer ${options.apiKey || process.env.MOLTCHECK_API_KEY}`;
  }

  const res = await fetch(`${API_BASE}/scan`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ url })
  });

  const data = await res.json();

  if (!res.ok) {
    if (res.status === 429) {
      console.error(`${COLORS.red}Rate limit reached.${COLORS.reset} Set MOLTCHECK_API_KEY for more scans.`);
      process.exit(1);
    }
    console.error(`${COLORS.red}Error:${COLORS.reset} ${data.error}`);
    process.exit(1);
  }

  return data;
}

function printResult(result, options = {}) {
  const { json, quiet } = options;

  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log();
  console.log(`${COLORS.bold}MoltCheck Security Scan${COLORS.reset}`);
  console.log(`${COLORS.gray}${'─'.repeat(50)}${COLORS.reset}`);
  console.log();
  console.log(`  ${COLORS.cyan}URL:${COLORS.reset}   ${result.url}`);
  console.log(`  ${COLORS.cyan}Score:${COLORS.reset} ${result.score}/100  Grade: ${GRADES[result.grade] || result.grade}`);
  console.log(`  ${COLORS.cyan}Type:${COLORS.reset}  ${result.isSkill ? '🦞 Moltbot Skill' : '📦 General Repo'}`);
  console.log();
  console.log(`  ${result.summary}`);
  console.log();

  if (result.risks && result.risks.length > 0) {
    console.log(`${COLORS.bold}Risks Found:${COLORS.reset}`);
    console.log();
    for (const risk of result.risks) {
      console.log(`  ${SEVERITY[risk.severity] || risk.severity}  ${risk.description}`);
      if (risk.location) {
        console.log(`  ${COLORS.gray}└─ ${risk.location}${COLORS.reset}`);
      }
    }
    console.log();
  }

  if (result.isSkill && result.permissions?.length > 0) {
    const undeclared = result.permissions.filter(p => !result.declaredPermissions?.includes(p));
    if (undeclared.length > 0) {
      console.log(`${COLORS.yellow}⚠ Undeclared permissions:${COLORS.reset} ${undeclared.join(', ')}`);
      console.log();
    }
  }

  console.log(`${COLORS.gray}Report: ${result.reportUrl}${COLORS.reset}`);
  console.log();

  // Exit code based on grade
  if (!quiet) {
    if (result.grade === 'F') process.exit(2);
    if (result.grade === 'D') process.exit(1);
  }
}

function printHelp() {
  console.log(`
${COLORS.bold}moltcheck${COLORS.reset} - Security scanner for AI agent skills

${COLORS.bold}USAGE${COLORS.reset}
  moltcheck scan <github-url>     Scan a repository
  moltcheck check <github-url>    Alias for scan
  moltcheck help                  Show this help

${COLORS.bold}OPTIONS${COLORS.reset}
  --json          Output as JSON
  --quiet         Don't exit with error code on bad grades
  --key <key>     API key (or set MOLTCHECK_API_KEY)

${COLORS.bold}EXAMPLES${COLORS.reset}
  moltcheck scan https://github.com/owner/repo
  moltcheck scan owner/repo
  moltcheck scan owner/repo --json
  
${COLORS.bold}PRE-INSTALL HOOK${COLORS.reset}
  # Add to your shell profile:
  clawdhub_safe() {
    if [ "$1" = "install" ]; then
      moltcheck scan "$2" --quiet || return 1
    fi
    clawdhub "$@"
  }

${COLORS.bold}ENVIRONMENT${COLORS.reset}
  MOLTCHECK_API_KEY    API key for higher rate limits

${COLORS.bold}EXIT CODES${COLORS.reset}
  0    Grade A-C (safe)
  1    Grade D (warning)
  2    Grade F (dangerous)

${COLORS.gray}https://moltcheck.com${COLORS.reset}
`);
}

async function main() {
  const args = process.argv.slice(2);
  
  if (args.length === 0 || args[0] === 'help' || args[0] === '--help' || args[0] === '-h') {
    printHelp();
    process.exit(0);
  }

  const command = args[0];
  
  if (command !== 'scan' && command !== 'check') {
    // Assume it's a URL if not a command
    if (command.includes('github') || command.includes('/')) {
      args.unshift('scan');
    } else {
      console.error(`Unknown command: ${command}`);
      console.error(`Run 'moltcheck help' for usage`);
      process.exit(1);
    }
  }

  // Parse options
  const options = {
    json: args.includes('--json'),
    quiet: args.includes('--quiet'),
    apiKey: null
  };

  const keyIndex = args.indexOf('--key');
  if (keyIndex !== -1 && args[keyIndex + 1]) {
    options.apiKey = args[keyIndex + 1];
  }

  // Get URL input
  let urlInput = args[1];
  if (!urlInput || urlInput.startsWith('--')) {
    console.error('Error: URL required');
    console.error('Usage: moltcheck scan <github-url>');
    process.exit(1);
  }

  // SECURITY: Validate URL
  const validation = validateUrl(urlInput);
  if (!validation.valid) {
    console.error(`${COLORS.red}Error:${COLORS.reset} ${validation.error}`);
    process.exit(1);
  }

  try {
    const result = await scan(validation.url, options);
    printResult(result, options);
  } catch (err) {
    console.error(`${COLORS.red}Error:${COLORS.reset} ${err.message}`);
    process.exit(1);
  }
}

main();
