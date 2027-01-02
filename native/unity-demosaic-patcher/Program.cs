using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using AssetsTools.NET;
using AssetsTools.NET.Extra;

namespace DLboxUnityPatcher
{
    internal class ScanShaderEntry
    {
        public string relPath;
        public bool isBundle;
        public string bundleEntryName;
        public long pathId;
        public string shaderName;
        public int passCount;
        public bool alreadyZero;
        public bool suggested;
        public string reason;
    }

    internal class PatchTarget
    {
        public string relPath { get; set; }
        public bool isBundle { get; set; }
        public string bundleEntryName { get; set; }
        public long pathId { get; set; }
        public string shaderName { get; set; }
    }

    internal class BackupManifest
    {
        public string patchedAt;
        public List<string> backedUpFiles = new List<string>();
        public List<PatchTarget> patchedShaders = new List<PatchTarget>();
        public bool crcCleared;
    }

    internal static class Program
    {
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer
        {
            MaxJsonLength = int.MaxValue
        };

        private static readonly HashSet<string> SkipDirNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "BepInEx",
            "MonoBleedingEdge",
            "dotnet",
            ".dlbox-bak",
            "DLboxBackups",
            "Saves",
            "SaveData"
        };

        private static readonly string[] StrongKeywords = new[]
        {
            "mosaic", "mozaik", "mozaic", "censor", "uncensor", "pixelate", "pixeliz",
            "keshigomu", "lid_mosaic", "モザイク", "局部", "马赛克", "馬賽克"
        };

        private static readonly Regex WeakMosaRegex = new Regex(@"(?:^|[/_.\-\s])mosa(?:$|[/_.\-\s0-9])", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex ComboBlurMaskRegex = new Regex(@"(?:blur|mask|hide|hidden)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex ComboSensitiveRegex = new Regex(@"(?:censor|mosaic|mozaik|genital|private|secret|body|skin|penis|vagina|nipple|crotch|局部|修正|隠し)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex NonMosaicUiRegex = new Regex(@"^(?:UI/|Sprites/|TextMeshPro/|Legacy Shaders/|Standard|Universal Render Pipeline/|HDRP/|Hidden/Internal|Hidden/Blit|Hidden/Video|Hidden/Universal Render Pipeline/|Particles/|Skybox/|Terrain/)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static int Main(string[] args)
        {
            Console.OutputEncoding = new UTF8Encoding(false);
            try
            {
                if (args.Length < 2)
                {
                    Emit(new { ok = false, message = "Usage: DLboxUnityPatcher.exe <scan|patch|restore> ..." });
                    return 1;
                }

                string cmd = args[0].Trim().ToLowerInvariant();
                if (cmd == "scan")
                {
                    return RunScan(args[1]);
                }
                if (cmd == "patch")
                {
                    if (args.Length < 4)
                    {
                        Emit(new { ok = false, message = "Usage: patch <gameDir> <backupDir> <targetsJsonPath>" });
                        return 1;
                    }
                    return RunPatch(args[1], args[2], args[3]);
                }
                if (cmd == "restore")
                {
                    if (args.Length < 3)
                    {
                        Emit(new { ok = false, message = "Usage: restore <gameDir> <backupDir>" });
                        return 1;
                    }
                    return RunRestore(args[1], args[2]);
                }

                Emit(new { ok = false, message = "Unknown command: " + cmd });
                return 1;
            }
            catch (Exception ex)
            {
                Emit(new { ok = false, message = ex.Message });
                return 1;
            }
        }

        private static void Emit(object payload)
        {
            Console.WriteLine(Json.Serialize(payload));
        }

        private static AssetsManager CreateAssetsManager()
        {
            var am = new AssetsManager();
            string exeDir = Path.GetDirectoryName(typeof(Program).Assembly.Location) ?? AppDomain.CurrentDomain.BaseDirectory;
            string tpkPath = Path.Combine(exeDir, "classdata.tpk");
            if (File.Exists(tpkPath))
            {
                am.LoadClassPackage(tpkPath);
            }
            return am;
        }

        private static void EnsureClassDatabase(AssetsManager am, AssetsFile afile)
        {
            try
            {
                string ver = afile.Metadata != null ? afile.Metadata.UnityVersion : null;
                if (!string.IsNullOrEmpty(ver) && ver != "0.0.0")
                {
                    am.LoadClassDatabaseFromPackage(ver);
                }
            }
            catch
            {
                // Ignore if embedded TypeTree is already present
            }
        }

        private static bool LooksLikeBundleHeader(string filePath)
        {
            try
            {
                byte[] buf = new byte[12];
                using (var fs = File.OpenRead(filePath))
                {
                    int read = fs.Read(buf, 0, buf.Length);
                    if (read < 7) return false;
                }
                string head = Encoding.ASCII.GetString(buf, 0, 8);
                return head.StartsWith("UnityFS", StringComparison.Ordinal) ||
                       head.StartsWith("UnityWeb", StringComparison.Ordinal) ||
                       head.StartsWith("UnityRaw", StringComparison.Ordinal);
            }
            catch
            {
                return false;
            }
        }

        private static bool IsCandidateUnityAssetFile(string fullPath, string gameDir)
        {
            string fileName = Path.GetFileName(fullPath);
            if (string.IsNullOrEmpty(fileName)) return false;
            if (fileName.EndsWith(".dlbox.tmp", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".dlbox.unp", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".bak", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".resS", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".resource", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".dll", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".pdb", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".json", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".txt", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".xml", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".png", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".jpg", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".ogg", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".wav", StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith(".mp4", StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }

            string ext = Path.GetExtension(fileName).ToLowerInvariant();
            if (ext == ".assets" || ext == ".bundle" || ext == ".unity3d" || ext == ".ab" || ext == ".assetbundle")
            {
                return true;
            }

            if (string.Equals(fileName, "globalgamemanagers", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(fileName, "mainData", StringComparison.OrdinalIgnoreCase) ||
                Regex.IsMatch(fileName, @"^level\d+$", RegexOptions.IgnoreCase))
            {
                return true;
            }

            // Extensionless bundle files inside StreamingAssets
            string rel = MakeRelativePath(gameDir, fullPath);
            if (string.IsNullOrEmpty(ext) && rel.IndexOf("StreamingAssets", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return LooksLikeBundleHeader(fullPath);
            }

            return false;
        }

        private static List<string> EnumerateCandidateFiles(string gameDir)
        {
            var results = new List<string>();
            var stack = new Stack<string>();
            stack.Push(gameDir);

            while (stack.Count > 0)
            {
                string dir = stack.Pop();
                string[] subDirs;
                try { subDirs = Directory.GetDirectories(dir); }
                catch { continue; }

                foreach (string sub in subDirs)
                {
                    string name = Path.GetFileName(sub);
                    if (SkipDirNames.Contains(name)) continue;
                    stack.Push(sub);
                }

                string[] files;
                try { files = Directory.GetFiles(dir); }
                catch { continue; }

                foreach (string f in files)
                {
                    if (IsCandidateUnityAssetFile(f, gameDir))
                    {
                        results.Add(f);
                    }
                }
            }

            return results;
        }

        private static List<string> FindAddressablesCatalogs(string gameDir)
        {
            var catalogs = new List<string>();
            try
            {
                foreach (string f in Directory.GetFiles(gameDir, "catalog.json", SearchOption.AllDirectories))
                {
                    string rel = MakeRelativePath(gameDir, f);
                    if (rel.IndexOf("StreamingAssets", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        catalogs.Add(f);
                    }
                }
            }
            catch
            {
                // Ignore
            }
            return catalogs;
        }

        private static string MakeRelativePath(string rootDir, string fullPath)
        {
            string normRoot = Path.GetFullPath(rootDir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            string normFull = Path.GetFullPath(fullPath);
            if (normFull.StartsWith(normRoot, StringComparison.OrdinalIgnoreCase))
            {
                return normFull.Substring(normRoot.Length).Replace('\\', '/');
            }
            return normFull.Replace('\\', '/');
        }

        private static void EvaluateMosaicSuggestion(string shaderName, out bool suggested, out string reason)
        {
            suggested = false;
            reason = string.Empty;
            if (string.IsNullOrWhiteSpace(shaderName)) return;

            string lower = shaderName.ToLowerInvariant();
            foreach (string kw in StrongKeywords)
            {
                if (lower.Contains(kw))
                {
                    suggested = true;
                    reason = kw;
                    return;
                }
            }

            if (WeakMosaRegex.IsMatch(shaderName))
            {
                suggested = true;
                reason = "mosa";
                return;
            }

            if (!NonMosaicUiRegex.IsMatch(shaderName) &&
                ComboBlurMaskRegex.IsMatch(shaderName) &&
                ComboSensitiveRegex.IsMatch(shaderName))
            {
                suggested = true;
                reason = "mask/blur";
            }
        }

        private static string ExtractShaderName(AssetTypeValueField baseField)
        {
            try
            {
                var parsedForm = baseField["m_ParsedForm"];
                if (parsedForm != null && !parsedForm.IsDummy)
                {
                    var pfName = parsedForm["m_Name"];
                    if (pfName != null && !pfName.IsDummy)
                    {
                        string s = pfName.AsString;
                        if (!string.IsNullOrWhiteSpace(s)) return s.Trim();
                    }
                }
            }
            catch { }

            try
            {
                var topName = baseField["m_Name"];
                if (topName != null && !topName.IsDummy)
                {
                    string s = topName.AsString;
                    if (!string.IsNullOrWhiteSpace(s)) return s.Trim();
                }
            }
            catch { }

            return string.Empty;
        }

        private static void InspectShaderPasses(AssetTypeValueField baseField, out int passCount, out bool alreadyZero)
        {
            passCount = 0;
            int nonZeroCount = 0;

            var parsedForm = baseField["m_ParsedForm"];
            if (parsedForm == null || parsedForm.IsDummy)
            {
                alreadyZero = false;
                return;
            }

            var subShaders = parsedForm["m_SubShaders"];
            if (subShaders == null || subShaders.IsDummy)
            {
                alreadyZero = false;
                return;
            }
            var subArray = subShaders["Array"];
            if (subArray == null || subArray.IsDummy)
            {
                alreadyZero = false;
                return;
            }

            foreach (var sub in subArray.Children)
            {
                var passes = sub["m_Passes"];
                if (passes == null || passes.IsDummy) continue;
                var passArray = passes["Array"];
                if (passArray == null || passArray.IsDummy) continue;

                foreach (var pass in passArray.Children)
                {
                    var state = pass["m_State"];
                    if (state == null || state.IsDummy) continue;
                    passCount++;

                    var rt0 = state["rtBlend0"];
                    if (rt0 != null && !rt0.IsDummy)
                    {
                        var colMask = rt0["colMask"];
                        if (colMask != null && !colMask.IsDummy)
                        {
                            var valField = colMask["val"];
                            var nameField = colMask["name"];
                            float v = (valField != null && !valField.IsDummy) ? valField.AsFloat : 15f;
                            string n = (nameField != null && !nameField.IsDummy) ? (nameField.AsString ?? string.Empty) : string.Empty;
                            if (Math.Abs(v) > 0.001f || !string.IsNullOrEmpty(n))
                            {
                                nonZeroCount++;
                            }
                        }
                    }
                }
            }

            alreadyZero = passCount > 0 && nonZeroCount == 0;
        }

        private static bool ZeroShaderColMask(AssetTypeValueField baseField)
        {
            bool changed = false;
            var parsedForm = baseField["m_ParsedForm"];
            if (parsedForm == null || parsedForm.IsDummy) return false;
            var subShaders = parsedForm["m_SubShaders"];
            if (subShaders == null || subShaders.IsDummy) return false;
            var subArray = subShaders["Array"];
            if (subArray == null || subArray.IsDummy) return false;

            foreach (var sub in subArray.Children)
            {
                var passes = sub["m_Passes"];
                if (passes == null || passes.IsDummy) continue;
                var passArray = passes["Array"];
                if (passArray == null || passArray.IsDummy) continue;

                foreach (var pass in passArray.Children)
                {
                    var state = pass["m_State"];
                    if (state == null || state.IsDummy) continue;

                    for (int i = 0; i < 8; i++)
                    {
                        var rt = state["rtBlend" + i];
                        if (rt == null || rt.IsDummy) continue;
                        var colMask = rt["colMask"];
                        if (colMask == null || colMask.IsDummy) continue;
                        var valField = colMask["val"];
                        var nameField = colMask["name"];
                        if (valField != null && !valField.IsDummy)
                        {
                            if (Math.Abs(valField.AsFloat) > 0.0001f)
                            {
                                valField.Value.AsFloat = 0f;
                                changed = true;
                            }
                        }
                        if (nameField != null && !nameField.IsDummy && !string.IsNullOrEmpty(nameField.AsString))
                        {
                            nameField.Value.AsString = string.Empty;
                            changed = true;
                        }
                    }
                }
            }

            return changed;
        }

        private static void ScanAssetsFileInstance(
            AssetsManager am,
            AssetsFileInstance afileInst,
            string relPath,
            bool isBundle,
            string bundleEntryName,
            List<ScanShaderEntry> output,
            ref string detectedUnityVersion)
        {
            if (afileInst == null || afileInst.file == null) return;
            if (string.IsNullOrEmpty(detectedUnityVersion) && afileInst.file.Metadata != null)
            {
                string ver = afileInst.file.Metadata.UnityVersion;
                if (!string.IsNullOrEmpty(ver) && ver != "0.0.0") detectedUnityVersion = ver;
            }

            var shaderInfos = afileInst.file.GetAssetsOfType(AssetClassID.Shader);
            if (shaderInfos == null || shaderInfos.Count == 0) return;

            EnsureClassDatabase(am, afileInst.file);

            foreach (var info in shaderInfos)
            {
                try
                {
                    var baseField = am.GetBaseField(afileInst, info);
                    if (baseField == null) continue;
                    string shaderName = ExtractShaderName(baseField);
                    if (string.IsNullOrEmpty(shaderName)) continue;

                    int passCount;
                    bool alreadyZero;
                    InspectShaderPasses(baseField, out passCount, out alreadyZero);
                    if (passCount <= 0) continue;

                    bool suggested;
                    string reason;
                    EvaluateMosaicSuggestion(shaderName, out suggested, out reason);

                    output.Add(new ScanShaderEntry
                    {
                        relPath = relPath,
                        isBundle = isBundle,
                        bundleEntryName = bundleEntryName ?? string.Empty,
                        pathId = info.PathId,
                        shaderName = shaderName,
                        passCount = passCount,
                        alreadyZero = alreadyZero,
                        suggested = suggested,
                        reason = reason
                    });
                }
                catch
                {
                    // Skip unreadable shader entry
                }
            }
        }

        private static int RunScan(string gameDir)
        {
            if (!Directory.Exists(gameDir))
            {
                Emit(new { ok = false, message = "Game directory does not exist: " + gameDir });
                return 1;
            }

            var candidates = EnumerateCandidateFiles(gameDir);
            var shaders = new List<ScanShaderEntry>();
            string unityVersion = string.Empty;
            int scannedFiles = 0;

            var am = CreateAssetsManager();
            try
            {
                foreach (string filePath in candidates)
                {
                    string relPath = MakeRelativePath(gameDir, filePath);
                    bool isBundle = LooksLikeBundleHeader(filePath);
                    scannedFiles++;

                    try
                    {
                        if (isBundle)
                        {
                            var bunInst = am.LoadBundleFile(filePath, true);
                            try
                            {
                                var dirInfos = bunInst.file.BlockAndDirInfo.DirectoryInfos;
                                for (int idx = 0; idx < dirInfos.Count; idx++)
                                {
                                    if (!bunInst.file.IsAssetsFile(idx)) continue;
                                    string entryName = dirInfos[idx].Name;
                                    var afileInst = am.LoadAssetsFileFromBundle(bunInst, idx, false);
                                    ScanAssetsFileInstance(am, afileInst, relPath, true, entryName, shaders, ref unityVersion);
                                }
                            }
                            finally
                            {
                                am.UnloadAll(false);
                            }
                        }
                        else
                        {
                            var afileInst = am.LoadAssetsFile(filePath, false);
                            try
                            {
                                ScanAssetsFileInstance(am, afileInst, relPath, false, string.Empty, shaders, ref unityVersion);
                            }
                            finally
                            {
                                am.UnloadAll(false);
                            }
                        }
                    }
                    catch
                    {
                        am.UnloadAll(false);
                    }
                }
            }
            finally
            {
                am.UnloadAll(true);
            }

            // Sort suggested mosaic shaders first, then alphabetically
            shaders.Sort((a, b) =>
            {
                if (a.suggested != b.suggested) return a.suggested ? -1 : 1;
                return string.Compare(a.shaderName, b.shaderName, StringComparison.OrdinalIgnoreCase);
            });

            var catalogs = FindAddressablesCatalogs(gameDir);

            Emit(new
            {
                ok = true,
                unityVersion = unityVersion,
                scannedFiles = scannedFiles,
                totalShaders = shaders.Count,
                suggestedCount = shaders.Count(s => s.suggested),
                hasAddressablesCatalog = catalogs.Count > 0,
                shaders = shaders
            });
            return 0;
        }

        private static BackupManifest LoadOrCreateManifest(string manifestPath)
        {
            if (File.Exists(manifestPath))
            {
                try
                {
                    var loaded = Json.Deserialize<BackupManifest>(File.ReadAllText(manifestPath, Encoding.UTF8));
                    if (loaded != null)
                    {
                        if (loaded.backedUpFiles == null) loaded.backedUpFiles = new List<string>();
                        if (loaded.patchedShaders == null) loaded.patchedShaders = new List<PatchTarget>();
                        return loaded;
                    }
                }
                catch { }
            }
            return new BackupManifest();
        }

        private static void EnsureBackup(string gameDir, string backupDir, string relPath, BackupManifest manifest)
        {
            string normRel = relPath.Replace('\\', '/');
            string srcFull = Path.Combine(gameDir, normRel.Replace('/', Path.DirectorySeparatorChar));
            string bakFull = Path.Combine(backupDir, "files", normRel.Replace('/', Path.DirectorySeparatorChar));
            string bakParent = Path.GetDirectoryName(bakFull);
            if (!string.IsNullOrEmpty(bakParent)) Directory.CreateDirectory(bakParent);

            if (!File.Exists(bakFull) && File.Exists(srcFull))
            {
                File.Copy(srcFull, bakFull, false);
            }
            if (!manifest.backedUpFiles.Contains(normRel, StringComparer.OrdinalIgnoreCase))
            {
                manifest.backedUpFiles.Add(normRel);
            }
        }

        private static void AtomicReplaceFile(string tmpPath, string destPath)
        {
            if (File.Exists(destPath))
            {
                File.Delete(destPath);
            }
            File.Move(tmpPath, destPath);
        }

        private static int RunPatch(string gameDir, string backupDir, string targetsJsonPath)
        {
            if (!Directory.Exists(gameDir))
            {
                Emit(new { ok = false, message = "Game directory does not exist" });
                return 1;
            }
            if (!File.Exists(targetsJsonPath))
            {
                Emit(new { ok = false, message = "Targets file not found" });
                return 1;
            }

            var targets = Json.Deserialize<List<PatchTarget>>(File.ReadAllText(targetsJsonPath, Encoding.UTF8));
            if (targets == null || targets.Count == 0)
            {
                Emit(new { ok = false, message = "No shader targets selected" });
                return 1;
            }

            Directory.CreateDirectory(backupDir);
            string manifestPath = Path.Combine(backupDir, "manifest.json");
            var manifest = LoadOrCreateManifest(manifestPath);

            int patchedShaders = 0;
            int patchedFiles = 0;
            bool touchedAnyBundle = false;
            var am = CreateAssetsManager();

            try
            {
                var groups = targets.GroupBy(t => (t.relPath ?? string.Empty).Replace('\\', '/'), StringComparer.OrdinalIgnoreCase);

                foreach (var group in groups)
                {
                    string relPath = group.Key;
                    string fullPath = Path.Combine(gameDir, relPath.Replace('/', Path.DirectorySeparatorChar));
                    if (!File.Exists(fullPath)) continue;

                    bool isBundle = group.First().isBundle || LooksLikeBundleHeader(fullPath);
                    string tmpPath = fullPath + ".dlbox.tmp";
                    string tmpUnpacked = fullPath + ".dlbox.unp";

                    try
                    {
                        if (isBundle)
                        {
                            var bunInst = am.LoadBundleFile(fullPath, true);
                            AssetBundleCompressionType origComp = bunInst.originalCompression;
                            bool fileChanged = false;

                            var byEntry = group.GroupBy(t => t.bundleEntryName ?? string.Empty, StringComparer.OrdinalIgnoreCase);
                            foreach (var entryGroup in byEntry)
                            {
                                int entryIdx = -1;
                                var dirInfos = bunInst.file.BlockAndDirInfo.DirectoryInfos;
                                for (int i = 0; i < dirInfos.Count; i++)
                                {
                                    if (string.Equals(dirInfos[i].Name, entryGroup.Key, StringComparison.OrdinalIgnoreCase))
                                    {
                                        entryIdx = i;
                                        break;
                                    }
                                }
                                if (entryIdx < 0) continue;

                                var afileInst = am.LoadAssetsFileFromBundle(bunInst, entryIdx, false);
                                EnsureClassDatabase(am, afileInst.file);
                                bool entryChanged = false;

                                foreach (var target in entryGroup)
                                {
                                    var info = afileInst.file.GetAssetInfo(target.pathId);
                                    if (info == null) continue;
                                    var baseField = am.GetBaseField(afileInst, info);
                                    if (baseField == null) continue;
                                    if (ZeroShaderColMask(baseField))
                                    {
                                        info.SetNewData(baseField);
                                        entryChanged = true;
                                        patchedShaders++;
                                        if (!manifest.patchedShaders.Any(x =>
                                            string.Equals(x.relPath, target.relPath, StringComparison.OrdinalIgnoreCase) &&
                                            x.pathId == target.pathId))
                                        {
                                            manifest.patchedShaders.Add(target);
                                        }
                                    }
                                }

                                if (entryChanged)
                                {
                                    dirInfos[entryIdx].SetNewData(afileInst.file);
                                    fileChanged = true;
                                }
                            }

                            if (fileChanged)
                            {
                                EnsureBackup(gameDir, backupDir, relPath, manifest);

                                if (origComp == AssetBundleCompressionType.None)
                                {
                                    using (var writer = new AssetsFileWriter(tmpPath))
                                    {
                                        bunInst.file.Write(writer);
                                    }
                                }
                                else
                                {
                                    using (var unw = new AssetsFileWriter(tmpUnpacked))
                                    {
                                        bunInst.file.Write(unw);
                                    }
                                    var repackBun = new AssetBundleFile();
                                    using (var fsIn = File.OpenRead(tmpUnpacked))
                                    using (var reader = new AssetsFileReader(fsIn))
                                    {
                                        repackBun.Read(reader);
                                        var targetComp = origComp == AssetBundleCompressionType.LZMA
                                            ? AssetBundleCompressionType.LZ4
                                            : origComp;
                                        using (var outWriter = new AssetsFileWriter(tmpPath))
                                        {
                                            repackBun.Pack(outWriter, targetComp);
                                        }
                                    }
                                    repackBun.Close();
                                    if (File.Exists(tmpUnpacked)) File.Delete(tmpUnpacked);
                                }

                                am.UnloadAll(false);
                                AtomicReplaceFile(tmpPath, fullPath);
                                patchedFiles++;
                                touchedAnyBundle = true;
                            }
                            else
                            {
                                am.UnloadAll(false);
                            }
                        }
                        else
                        {
                            var afileInst = am.LoadAssetsFile(fullPath, false);
                            EnsureClassDatabase(am, afileInst.file);
                            bool fileChanged = false;

                            foreach (var target in group)
                            {
                                var info = afileInst.file.GetAssetInfo(target.pathId);
                                if (info == null) continue;
                                var baseField = am.GetBaseField(afileInst, info);
                                if (baseField == null) continue;
                                if (ZeroShaderColMask(baseField))
                                {
                                    info.SetNewData(baseField);
                                    fileChanged = true;
                                    patchedShaders++;
                                    if (!manifest.patchedShaders.Any(x =>
                                        string.Equals(x.relPath, target.relPath, StringComparison.OrdinalIgnoreCase) &&
                                        x.pathId == target.pathId))
                                    {
                                        manifest.patchedShaders.Add(target);
                                    }
                                }
                            }

                            if (fileChanged)
                            {
                                EnsureBackup(gameDir, backupDir, relPath, manifest);
                                using (var writer = new AssetsFileWriter(tmpPath))
                                {
                                    afileInst.file.Write(writer);
                                }
                                am.UnloadAll(false);
                                AtomicReplaceFile(tmpPath, fullPath);
                                patchedFiles++;
                            }
                            else
                            {
                                am.UnloadAll(false);
                            }
                        }
                    }
                    catch
                    {
                        am.UnloadAll(false);
                        try { if (File.Exists(tmpPath)) File.Delete(tmpPath); } catch { }
                        try { if (File.Exists(tmpUnpacked)) File.Delete(tmpUnpacked); } catch { }
                        throw;
                    }
                }
            }
            finally
            {
                am.UnloadAll(true);
            }

            // Clear Addressables CRC checks if any bundle was patched
            bool crcCleared = false;
            if (touchedAnyBundle)
            {
                var catalogs = FindAddressablesCatalogs(gameDir);
                foreach (string catPath in catalogs)
                {
                    try
                    {
                        string content = File.ReadAllText(catPath, Encoding.UTF8);
                        string replaced = Regex.Replace(content, "\"m_Crc\"\\s*:\\s*[1-9]\\d*", "\"m_Crc\":0");
                        if (!string.Equals(content, replaced, StringComparison.Ordinal))
                        {
                            string catRel = MakeRelativePath(gameDir, catPath);
                            EnsureBackup(gameDir, backupDir, catRel, manifest);
                            File.WriteAllText(catPath, replaced, new UTF8Encoding(false));
                            crcCleared = true;
                        }
                    }
                    catch { }
                }
            }

            if (patchedFiles > 0)
            {
                manifest.patchedAt = DateTime.UtcNow.ToString("o");
                manifest.crcCleared = manifest.crcCleared || crcCleared;
                File.WriteAllText(manifestPath, Json.Serialize(manifest), new UTF8Encoding(false));
            }

            Emit(new
            {
                ok = true,
                patchedShaders = patchedShaders,
                patchedFiles = patchedFiles,
                crcCleared = crcCleared,
                message = patchedShaders > 0
                    ? string.Format("已完成静态去码：修补 {0} 个 Shader（涉及 {1} 个文件）", patchedShaders, patchedFiles)
                    : "选中的 Shader 均已归零或无需修改"
            });
            return 0;
        }

        private static int RunRestore(string gameDir, string backupDir)
        {
            if (!Directory.Exists(backupDir))
            {
                Emit(new { ok = false, message = "未找到静态去码备份记录" });
                return 1;
            }

            string filesRoot = Path.Combine(backupDir, "files");
            string manifestPath = Path.Combine(backupDir, "manifest.json");
            var relPaths = new List<string>();

            if (File.Exists(manifestPath))
            {
                var manifest = LoadOrCreateManifest(manifestPath);
                relPaths.AddRange(manifest.backedUpFiles);
            }
            if (relPaths.Count == 0 && Directory.Exists(filesRoot))
            {
                foreach (string f in Directory.GetFiles(filesRoot, "*", SearchOption.AllDirectories))
                {
                    relPaths.Add(MakeRelativePath(filesRoot, f));
                }
            }

            int restoredFiles = 0;
            foreach (string rel in relPaths.Distinct(StringComparer.OrdinalIgnoreCase))
            {
                string src = Path.Combine(filesRoot, rel.Replace('/', Path.DirectorySeparatorChar));
                string dest = Path.Combine(gameDir, rel.Replace('/', Path.DirectorySeparatorChar));
                if (!File.Exists(src)) continue;
                string destParent = Path.GetDirectoryName(dest);
                if (!string.IsNullOrEmpty(destParent)) Directory.CreateDirectory(destParent);
                File.Copy(src, dest, true);
                restoredFiles++;
            }

            try
            {
                Directory.Delete(backupDir, true);
            }
            catch { }

            Emit(new
            {
                ok = true,
                restoredFiles = restoredFiles,
                message = string.Format("已从备份还原 {0} 个原始文件", restoredFiles)
            });
            return 0;
        }
    }
}
