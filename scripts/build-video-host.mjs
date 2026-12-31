import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const srcFile = path.join(root, 'native', 'video-host', 'Program.cs');
const outDir = path.join(root, 'resources', 'video-host');
const outExe = path.join(outDir, 'DLboxVideoHost.exe');
const iconPath = path.join(root, 'resources', 'icon.ico');
const cscPath = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';

if (!fs.existsSync(cscPath)) {
  throw new Error(`csc.exe not found at ${cscPath}`);
}

const coreDll = path.join(outDir, 'Microsoft.Web.WebView2.Core.dll');
const wfDll = path.join(outDir, 'Microsoft.Web.WebView2.WinForms.dll');
if (!fs.existsSync(coreDll) || !fs.existsSync(wfDll)) {
  throw new Error(`Missing WebView2 DLLs in ${outDir}`);
}

const args = [
  '/nologo',
  '/target:winexe',
  '/platform:x64',
  '/optimize+',
  `/out:${outExe}`,
  `/reference:${coreDll}`,
  `/reference:${wfDll}`,
  '/reference:System.Windows.Forms.dll',
  '/reference:System.Drawing.dll'
];
if (fs.existsSync(iconPath)) {
  args.push(`/win32icon:${iconPath}`);
}
args.push(srcFile);

execFileSync(cscPath, args, { stdio: 'inherit' });
console.log(`Built ${outExe} (${fs.statSync(outExe).size} bytes)`);
