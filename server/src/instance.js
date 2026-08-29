import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';

const ANSI_RE = /\x1b\[[0-9;]*[A-Za-z]/g;
const LOG_LIMIT = 1000;
const STATS_INTERVAL = 3000;
const LIST_INTERVAL = 15000;

const JOIN_RE = /\[.*\]:\s+(\S+)\s+joined the game/;
const LEAVE_RE = /\[.*\]:\s+(\S+)\s+left the game/;
const LIST_RE = /There are (\d+) of a max of \d+ players online: ?(.*)/;
const STARTED_RE = /Done \([0-9.]+s\)! For help, type "help"/;

function readProcStat(pid) {
  try {
    const parts = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').trim().split(' ');
    // fields after comm may contain spaces in parens — index from the end
    const utime = parseInt(parts[13], 10);
    const stime = parseInt(parts[14], 10);
    const starttime = parseInt(parts[21], 10);
    return { utime, stime, starttime };
  } catch {
    return null;
  }
}

function readProcRss(pid) {
  try {
    const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
    const m = status.match(/VmRSS:\s+(\d+) kB/);
    return m ? (parseInt(m[1], 10) * 1024) : null;
  } catch {
    return null;
  }
}

const HZ = 100; // CLK_TCK on virtually all Linux builds

export class ServerInstance extends EventEmitter {
  constructor(meta, serversDir) {
    super();
    this.meta = meta;
    this.dir = path.join(serversDir, meta.id);
    this.proc = null;
    this.status = 'stopped'; // stopped | starting | running | stopping | crashed
    this.logs = [];
    this.players = [];
    this.stats = { cpu: 0, mem: 0 };
    this._statSampler = null;
    this._listTimer = null;
    this._lastCpuSample = null;
    this._stopTimeout = null;
  }

  get jarPath() {
    return path.join(this.dir, 'server.jar');
  }

  hasJar() {
    return fs.existsSync(this.jarPath);
  }

  log(line) {
    this.logs.push(line);
    if (this.logs.length > LOG_LIMIT) this.logs.shift();
    this.emit('log', line);
  }

  setStatus(status) {
    if (this.status === status) return;
    this.status = status;
    this.emit('status', status);
  }

  start() {
    if (this.proc) throw new Error('already running');
    if (!this.hasJar()) throw new Error('server.jar not found — upload it first');
    const m = this.meta;
    const args = [
      `-Xms${m.minMemory}M`,
      `-Xmx${m.maxMemory}M`,
      ...(m.javaArgs ? m.javaArgs.split(/\s+/).filter(Boolean) : []),
      '-jar', 'server.jar', 'nogui',
    ];
    this.setStatus('starting');
    this.log(`[panel] starting: java ${args.join(' ')}`);
    this.proc = spawn('java', args, {
      cwd: this.dir,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, MC_SERVER_NAME: m.id },
    });

    const onData = (buf) => {
      for (const raw of buf.toString('utf8').split(/\r?\n/)) {
        const line = raw.replace(ANSI_RE, '').trimEnd();
        if (!line) continue;
        this.log(line);
        this._parseLine(line);
      }
    };
    this.proc.stdout.on('data', onData);
    this.proc.stderr.on('data', onData);

    this.proc.on('error', (err) => {
      this.log(`[panel] process error: ${err.message}`);
      this._cleanup();
      this.setStatus('crashed');
    });

    this.proc.on('exit', (code) => {
      this.log(`[panel] process exited with code ${code}`);
      const wasCrash = this.status !== 'stopping' && code !== 0 && code !== null;
      this._cleanup();
      this.players = [];
      this.emit('players', []);
      this.setStatus(wasCrash ? 'crashed' : 'stopped');
    });

    this._statSampler = setInterval(() => this._sampleStats(), STATS_INTERVAL);
    this._listTimer = setInterval(() => {
      if (this.status === 'running') this.sendCommand('list');
    }, LIST_INTERVAL);
  }

  _parseLine(line) {
    let m;
    if ((m = line.match(JOIN_RE))) {
      if (!this.players.includes(m[1])) {
        this.players.push(m[1]);
        this.emit('players', this.players);
      }
    } else if ((m = line.match(LEAVE_RE))) {
      this.players = this.players.filter((p) => p !== m[1]);
      this.emit('players', this.players);
    } else if ((m = line.match(LIST_RE))) {
      const names = m[2] ? m[2].split(', ').map((s) => s.trim()).filter(Boolean) : [];
      this.players = names;
      this.emit('players', this.players);
    } else if (STARTED_RE.test(line)) {
      this.setStatus('running');
      this.sendCommand('list');
    }
  }

  _sampleStats() {
    const pid = this.proc?.pid;
    if (!pid) return;
    const stat = readProcStat(pid);
    const mem = readProcRss(pid);
    this.stats.mem = mem ?? this.stats.mem;
    if (stat) {
      const now = process.hrtime.bigint();
      if (this._lastCpuSample) {
        const cpuTicks = (stat.utime + stat.stime) - (this._lastCpuSample.utime + this._lastCpuSample.stime);
        const elapsedMs = Number(now - this._lastCpuSample.time) / 1e6;
        if (elapsedMs > 0) {
          // ticks -> ms of cpu time, divided by elapsed wall ms, *100 for percent
          this.stats.cpu = Math.round(((cpuTicks * (1000 / HZ)) / elapsedMs) * 100) / 100;
        }
      }
      this._lastCpuSample = { ...stat, time: now };
    }
    this.emit('stats', { ...this.stats });
  }

  sendCommand(cmd) {
    if (!this.proc || this.status === 'stopping') return false;
    this.proc.stdin.write(cmd + '\n');
    this.log(`[panel] > ${cmd}`);
    return true;
  }

  stop() {
    if (!this.proc) throw new Error('not running');
    this.setStatus('stopping');
    this.sendCommand('stop');
    this._stopTimeout = setTimeout(() => this.kill(), 60000);
  }

  kill() {
    if (!this.proc) return;
    this.proc.kill('SIGKILL');
  }

  _cleanup() {
    clearInterval(this._statSampler);
    clearInterval(this._listTimer);
    clearTimeout(this._stopTimeout);
    this._statSampler = this._listTimer = this._stopTimeout = null;
    this._lastCpuSample = null;
    this.proc = null;
    this.stats = { cpu: 0, mem: 0 };
    this.emit('stats', { ...this.stats });
  }
}
