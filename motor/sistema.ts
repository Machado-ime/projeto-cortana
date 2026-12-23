// O COMPUTADOR: lê processador, memória, disco, bateria e rede do Windows.
// A Cortana roda no Ubuntu do WSL, que só enxerga a própria fatia da máquina.
// Por isso quem mede é o PowerShell do Windows, e só enquanto alguém olha o
// painel Sistema: sem ninguém olhando, nada fica rodando.
// O que mostrar segue o Ward (github.com/Rudolf-Barbu/Ward, em Java, licença
// MIT). Nenhum código dele foi copiado.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

type Parte = { total: number; livre: number }; // em bytes
export type Leitura = {
  sistema: string; processador: string; nucleos: number; cpu: number; memoria: Parte; ligadoHa: number; // segundos
  discos: ({ letra: string } & Parte)[]; atividadeDoDisco: number;
  rede: { desce: number; sobe: number }; // bytes por segundo
  bateria: { carga: number; tomada: boolean } | null;
  programas: { nome: string; memoria: number }[]; // vazio até a primeira contagem
  ubuntu?: Parte;
};
export type Noticia = { leitura: Leitura } | { falha: string };

const POWERSHELL = "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe";

// Só leitura. Sem aspas duplas: elas se perdem na passagem do Ubuntu para o Windows.
// Quando o motor fecha a ligação, a escrita falha e o programa termina sozinho.
export const ROTEIRO = `
$ErrorActionPreference = 'Stop'
$saida = New-Object IO.StreamWriter ([Console]::OpenStandardOutput()), (New-Object Text.UTF8Encoding $false)
$saida.AutoFlush = $true
function Contador($grupo, $nome) { $c = New-Object Diagnostics.PerformanceCounter $grupo, $nome, '_Total'; $null = $c.NextValue(); $c }
$cpu = Contador 'Processor Information' '% Processor Utility'
$parado = Contador 'PhysicalDisk' '% Idle Time'
$livre = New-Object Diagnostics.PerformanceCounter 'Memory', 'Available Bytes'
$so = Get-CimInstance Win32_OperatingSystem
$chip = (Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0').ProcessorNameString
# Só discos de verdade: o Google Drive também aparece como uma letra.
$letras = @(Get-CimInstance Win32_LogicalDiskToPartition | ForEach-Object { $_.Dependent.DeviceID })
Add-Type -AssemblyName System.Windows.Forms
$programas = @(); $placas = @(); $antes = $null; $volta = 0
while ($true) {
  if ($volta % 10 -eq 0) {
    $placas = @([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object { $_.OperationalStatus -eq 'Up' -and $_.GetIPProperties().GatewayAddresses.Count -gt 0 })
    $antes = $null
  }
  if ($volta % 10 -eq 1) {
    $soma = @{}
    try {
      foreach ($p in (New-Object Diagnostics.PerformanceCounterCategory 'Process').ReadCategory()['working set - private'].Values) {
        $nome = $p.InstanceName -replace '#\\d+$', ''
        if ($nome -ne '_Total' -and $nome -ne 'Idle') { $soma[$nome] += $p.RawValue }
      }
    } catch { }
    $programas = @($soma.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 5 | ForEach-Object { @{ nome = $_.Key; memoria = $_.Value } })
  }
  $agora = [Diagnostics.Stopwatch]::GetTimestamp() / [Diagnostics.Stopwatch]::Frequency
  $desce = 0; $sobe = 0
  foreach ($n in $placas) { try { $e = $n.GetIPStatistics(); $desce += $e.BytesReceived; $sobe += $e.BytesSent } catch { } }
  $rede = @{ desce = 0; sobe = 0 }
  if ($antes) { $s = $agora - $antes.hora; $rede = @{ desce = [Math]::Max(0, ($desce - $antes.desce) / $s); sobe = [Math]::Max(0, ($sobe - $antes.sobe) / $s) } }
  $antes = @{ hora = $agora; desce = $desce; sobe = $sobe }
  $luz = [Windows.Forms.SystemInformation]::PowerStatus
  $bateria = $null
  if (-not ($luz.BatteryChargeStatus -band 128) -and $luz.BatteryLifePercent -le 1) { $bateria = @{ carga = [Math]::Round($luz.BatteryLifePercent * 100); tomada = ($luz.PowerLineStatus -eq 'Online') } }
  $discos = @([IO.DriveInfo]::GetDrives() | Where-Object { $letras -contains $_.Name.Substring(0, 2) -and $_.IsReady } | ForEach-Object { @{ letra = $_.Name.Substring(0, 2); total = $_.TotalSize; livre = $_.TotalFreeSpace } })
  $saida.WriteLine((ConvertTo-Json -Compress -Depth 4 @{
    sistema = $so.Caption; processador = $chip; nucleos = [Environment]::ProcessorCount
    cpu = [Math]::Min(100, $cpu.NextValue()); memoria = @{ total = $so.TotalVisibleMemorySize * 1024; livre = $livre.NextValue() }
    ligadoHa = ((Get-Date) - $so.LastBootUpTime).TotalSeconds; discos = $discos
    atividadeDoDisco = [Math]::Max(0, 100 - $parado.NextValue()); rede = $rede; bateria = $bateria; programas = $programas
  }))
  $volta++
  Start-Sleep -Seconds 3
}
`;

/** A memória do Ubuntu inteiro, que é uma fatia da memória do Windows. */
export function memoriaDoUbuntu(texto: string): Parte | undefined {
  const kb = (nome: string) => Number(new RegExp(`^${nome}:\\s+(\\d+) kB`, "m").exec(texto)?.[1]) * 1024;
  const parte = { total: kb("MemTotal"), livre: kb("MemAvailable") };
  return parte.total && parte.livre ? parte : undefined;
}

export class Sistema {
  private ouvintes = new Set<(n: Noticia) => void>();
  private processo?: ReturnType<typeof spawn>;
  private ultima?: Leitura;
  private espera?: ReturnType<typeof setTimeout>;
  private comando: string[];
  private descanso: number;

  constructor({ comando = [POWERSHELL, "-NoProfile", "-NonInteractive", "-Command", ROTEIRO], descanso = 15_000 } = {}) {
    this.comando = comando;
    this.descanso = descanso;
  }

  /** Começa a ler, se ninguém estava olhando. Devolve como parar de olhar. */
  assistir(ouvinte: (n: Noticia) => void): () => void {
    clearTimeout(this.espera);
    this.ouvintes.add(ouvinte);
    if (!this.processo) this.ligar();
    else if (this.ultima) ouvinte({ leitura: this.ultima });
    return () => {
      // Fechar e abrir logo em seguida não paga a partida de novo.
      if (this.ouvintes.delete(ouvinte) && !this.ouvintes.size) this.espera = setTimeout(() => this.desligar(), this.descanso).unref();
    };
  }

  private contar(n: Noticia) { for (const o of [...this.ouvintes]) o(n); }

  private ligar() {
    const processo = spawn(this.comando[0], this.comando.slice(1), { stdio: ["ignore", "pipe", "pipe"], cwd: "/" });
    this.processo = processo;
    let resto = "", erros = "";
    processo.stdout!.setEncoding("utf-8").on("data", (d: string) => {
      const linhas = (resto + d).split("\n");
      resto = linhas.pop()!;
      if (this.processo !== processo) return;
      for (const linha of linhas) {
        if (!linha.trim()) continue;
        try {
          this.ultima = { ...JSON.parse(linha), ubuntu: memoriaDoUbuntu(readFileSync("/proc/meminfo", "utf-8")) } as Leitura;
          this.contar({ leitura: this.ultima });
        } catch { console.warn("Sistema: leitura ilegível."); }
      }
    });
    processo.stderr!.setEncoding("utf-8").on("data", (d: string) => { erros = (erros + d).slice(-500); });
    const acabou = () => {
      if (this.processo !== processo) return; // fui eu que desliguei
      this.processo = this.ultima = undefined;
      console.warn(`Sistema: a leitura parou. ${erros}`);
      this.contar({ falha: "Não consegui ler os dados do Windows." });
    };
    processo.on("error", (e) => { erros = e.message; acabou(); });
    processo.on("close", acabou);
  }

  desligar() {
    clearTimeout(this.espera);
    const p = this.processo;
    this.processo = this.ultima = undefined;
    p?.stdout?.destroy();
    p?.kill();
  }
}
