import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const srcFile = path.join(root, 'native', 'unity-demosaic-patcher', 'Program.cs');
const outDir = path.join(root, 'resources', 'unity-demosaic', 'patcher');
const outExe = path.join(outDir, 'DLboxUnityPatcher.exe');
const atDll = path.join(outDir, 'AssetsTools.NET.dll');
const cscPath = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';

if (!fs.existsSync(cscPath)) {
  throw new Error(`csc.exe not found at ${cscPath}`);
}
if (!fs.existsSync(atDll)) {
  throw new Error(`Missing AssetsTools.NET.dll in ${outDir}`);
}

const args = [
  '/nologo',
  '/target:exe',
  '/platform:anycpu',
  '/optimize+',
  `/out:${outExe}`,
  `/reference:${atDll}`,
  '/reference:System.dll',
  '/reference:System.Core.dll',
  '/reference:System.Web.Extensions.dll',
  srcFile
];

execFileSync(cscPath, args, { stdio: 'inherit' });
console.log(`Built ${outExe} (${fs.statSync(outExe).size} bytes)`);
