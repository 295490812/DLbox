import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  FolderOpen,
  Layers,
  Loader2,
  Power,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Wrench,
  X
} from 'lucide-react';
import type {
  UnityDemosaicStatus,
  UnityStaticScanResult,
  UnityStaticShaderItem
} from '../shared/types';

interface UnityDemosaicModalProps {
  workId: string;
  workTitle: string;
  status: UnityDemosaicStatus;
  onStatusChange: (next: UnityDemosaicStatus) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

function makeShaderKey(s: Pick<UnityStaticShaderItem, 'relPath' | 'bundleEntryName' | 'pathId'>): string {
  return `${s.relPath}|${s.bundleEntryName}|${s.pathId}`;
}

export default function UnityDemosaicModal({
  workId,
  workTitle,
  status,
  onStatusChange,
  onNotify,
  onClose
}: UnityDemosaicModalProps) {
  const [modeTab, setModeTab] = useState<'dynamic' | 'static'>('dynamic');
  const [busyAction, setBusyAction] = useState<string>('');
  const [scanResult, setScanResult] = useState<UnityStaticScanResult | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [showAllShaders, setShowAllShaders] = useState(false);
  const [shaderQuery, setShaderQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyAction) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busyAction, onClose]);

  const handleInstallDynamic = async () => {
    if (busyAction) return;
    setBusyAction('installDynamic');
    try {
      const res = await window.dlsiteApi.installDynamicDemosaic(workId);
      onStatusChange(res.status);
      onNotify(res.message);
    } catch (err) {
      onNotify(`安装失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction('');
    }
  };

  const handleToggleDynamic = async () => {
    if (busyAction) return;
    setBusyAction('toggleDynamic');
    try {
      const res = await window.dlsiteApi.toggleDynamicDemosaic(workId, !status.dynamicEnabled);
      onStatusChange(res.status);
      onNotify(res.message);
    } catch (err) {
      onNotify(`切换失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction('');
    }
  };

  const handleUninstallDynamic = async () => {
    if (busyAction) return;
    setBusyAction('uninstallDynamic');
    try {
      const res = await window.dlsiteApi.uninstallDynamicDemosaic(workId);
      onStatusChange(res.status);
      onNotify(res.message);
    } catch (err) {
      onNotify(`卸载失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction('');
    }
  };

  const handleOpenTextures = async () => {
    const res = await window.dlsiteApi.openDemosaicTexturesDir(workId);
    if (!res.ok) onNotify(res.message);
  };

  const handleScanStatic = async () => {
    if (busyAction) return;
    setBusyAction('scanStatic');
    try {
      const res = await window.dlsiteApi.scanStaticDemosaic(workId);
      setScanResult(res);
      if (!res.ok) {
        onNotify(res.message || '扫描 Shader 失败');
        return;
      }
      const autoSelected = new Set<string>();
      for (const s of res.shaders) {
        if (s.suggested && !s.alreadyZero) {
          autoSelected.add(makeShaderKey(s));
        }
      }
      setSelectedKeys(autoSelected);
      setShowAllShaders(res.suggestedCount === 0);
    } catch (err) {
      onNotify(`扫描失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction('');
    }
  };

  const handleApplyStatic = async () => {
    if (busyAction || !scanResult) return;
    const targets = scanResult.shaders
      .filter((s) => selectedKeys.has(makeShaderKey(s)))
      .map((s) => ({
        relPath: s.relPath,
        isBundle: s.isBundle,
        bundleEntryName: s.bundleEntryName,
        pathId: s.pathId,
        shaderName: s.shaderName
      }));
    if (targets.length === 0) {
      onNotify('请先勾选至少 1 个 Shader');
      return;
    }

    setBusyAction('applyStatic');
    try {
      const res = await window.dlsiteApi.applyStaticDemosaic(workId, targets);
      onStatusChange(res.status);
      onNotify(res.message);
      if (res.ok) {
        // Refresh scan state so patched shaders reflect alreadyZero
        const refreshed = await window.dlsiteApi.scanStaticDemosaic(workId).catch(() => null);
        if (refreshed?.ok) {
          setScanResult(refreshed);
          setSelectedKeys(new Set());
        }
      }
    } catch (err) {
      onNotify(`修补失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction('');
    }
  };

  const handleRestoreStatic = async () => {
    if (busyAction) return;
    setBusyAction('restoreStatic');
    try {
      const res = await window.dlsiteApi.restoreStaticDemosaic(workId);
      onStatusChange(res.status);
      onNotify(res.message);
      if (res.ok) {
        setScanResult(null);
        setSelectedKeys(new Set());
      }
    } catch (err) {
      onNotify(`还原失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction('');
    }
  };

  const visibleShaders = useMemo(() => {
    if (!scanResult) return [];
    const q = shaderQuery.trim().toLowerCase();
    return scanResult.shaders.filter((s) => {
      if (!showAllShaders && !q && !s.suggested) return false;
      if (q) {
        const hay = `${s.shaderName} ${s.relPath} ${s.reason || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scanResult, showAllShaders, shaderQuery]);

  const toggleShaderSelection = (item: UnityStaticShaderItem) => {
    const key = makeShaderKey(item);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const backendLabel = status.backend === 'il2cpp' ? 'IL2CPP' : 'Mono';
  const archLabel = status.arch || 'x64';

  return (
    <div
      className="modal-backdrop"
      onClick={() => {
        if (!busyAction) onClose();
      }}
    >
      <div className="modal-box dm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="dm-modal-head">
          <div className="dm-modal-title-group">
            <h3 className="dm-modal-title">
              <Sparkles size={16} /> Unity 去马赛克
            </h3>
            <span className="dm-env-pill">
              Unity · {backendLabel} ({archLabel})
            </span>
          </div>
          <button
            type="button"
            className="icon-btn dm-close-btn"
            disabled={Boolean(busyAction)}
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>

        <div className="dm-work-subtitle">{workTitle}</div>

        <div className="dm-mode-tabs">
          <button
            type="button"
            className={`dm-mode-tab ${modeTab === 'dynamic' ? 'active' : ''}`}
            onClick={() => setModeTab('dynamic')}
          >
            <Layers size={14} />
            <span>动态去码</span>
            {status.dynamicInstalled && (
              <span className={`dm-tab-dot ${status.dynamicEnabled ? 'on' : 'off'}`} />
            )}
          </button>
          <button
            type="button"
            className={`dm-mode-tab ${modeTab === 'static' ? 'active' : ''}`}
            onClick={() => setModeTab('static')}
          >
            <Wrench size={14} />
            <span>静态去码</span>
            {status.staticPatched && <span className="dm-tab-dot on" />}
          </button>
        </div>

        {modeTab === 'dynamic' ? (
          <div className="dm-panel">
            <div className="dm-status-card">
              <div className="dm-status-row">
                <span className="dm-status-label">当前状态</span>
                <span
                  className={`dm-status-badge ${
                    status.dynamicInstalled
                      ? status.dynamicEnabled
                        ? 'active'
                        : 'paused'
                      : 'idle'
                  }`}
                >
                  {status.dynamicInstalled
                    ? status.dynamicEnabled
                      ? '已启用'
                      : '已停用'
                    : '未安装'}
                </span>
              </div>
              <div className="dm-status-row">
                <span className="dm-status-label">匹配组件</span>
                <span className="dm-status-val">
                  BepInEx 6 ({backendLabel} {archLabel}) + {status.dynamicPluginName}
                </span>
              </div>
              <div className="dm-meta-hint">
                不修改游戏原文件，支持 URP 后处理与加密资源包；游戏内按 <code>F7</code> 可随时切换对比。
              </div>
            </div>

            {status.dynamicInstalled && (
              <div className="dm-inline-tools">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={Boolean(busyAction)}
                  onClick={() => void handleToggleDynamic()}
                >
                  {busyAction === 'toggleDynamic' ? (
                    <Loader2 size={13} className="spin" />
                  ) : (
                    <Power size={13} />
                  )}{' '}
                  {status.dynamicEnabled ? '停用动态去码' : '启用动态去码'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={Boolean(busyAction)}
                  onClick={() => void handleOpenTextures()}
                >
                  <FolderOpen size={13} /> 外部贴图目录
                </button>
                <button
                  type="button"
                  className="btn btn-danger-soft btn-sm"
                  disabled={Boolean(busyAction)}
                  onClick={() => void handleUninstallDynamic()}
                >
                  {busyAction === 'uninstallDynamic' ? (
                    <Loader2 size={13} className="spin" />
                  ) : (
                    <Trash2 size={13} />
                  )}{' '}
                  卸载还原
                </button>
              </div>
            )}

            <div className="modal-actions dm-footer-actions">
              {!status.dynamicInstalled && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={Boolean(busyAction) || !status.bundledReady}
                  onClick={() => void handleInstallDynamic()}
                >
                  {busyAction === 'installDynamic' ? (
                    <>
                      <Loader2 size={14} className="spin" /> 正在部署...
                    </>
                  ) : (
                    '一键安装动态去码'
                  )}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={Boolean(busyAction)}
                onClick={onClose}
              >
                关闭
              </button>
            </div>
          </div>
        ) : (
          <div className="dm-panel">
            {status.staticPatched && (
              <div className="dm-patched-banner">
                <div className="dm-patched-banner-head">
                  <span className="dm-patched-banner-title">
                    <CheckCircle2 size={14} /> 已静态修补 {status.staticPatchedCount} 个 Shader
                    {status.staticCrcCleared ? '（已自动处理 CRC）' : ''}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleRestoreStatic()}
                  >
                    {busyAction === 'restoreStatic' ? (
                      <Loader2 size={13} className="spin" />
                    ) : (
                      <RotateCcw size={13} />
                    )}{' '}
                    还原原始文件
                  </button>
                </div>
                {status.staticPatchedShaders.length > 0 && (
                  <div className="dm-patched-names">
                    {status.staticPatchedShaders.slice(0, 6).join('、')}
                    {status.staticPatchedShaders.length > 6
                      ? ` 等 ${status.staticPatchedShaders.length} 项`
                      : ''}
                  </div>
                )}
              </div>
            )}

            <div className="dm-static-toolbar">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={Boolean(busyAction)}
                onClick={() => void handleScanStatic()}
              >
                {busyAction === 'scanStatic' ? (
                  <>
                    <Loader2 size={13} className="spin" /> 正在扫描资产...
                  </>
                ) : (
                  <>
                    <Search size={13} /> {scanResult ? '重新扫描 Shader' : '扫描马赛克 Shader'}
                  </>
                )}
              </button>
              {scanResult && scanResult.ok && (
                <span className="dm-scan-summary">
                  {scanResult.unityVersion ? `Unity ${scanResult.unityVersion} · ` : ''}
                  共 {scanResult.totalShaders} 个 Shader，推荐 {scanResult.suggestedCount} 个
                </span>
              )}
            </div>

            {!scanResult ? (
              <div className="dm-static-placeholder">
                直接将马赛克 Shader 的 <code>colMask</code> 归零（零运行时注入），修改前自动备份原文件并可随时一键还原。
              </div>
            ) : !scanResult.ok ? (
              <div className="dm-static-placeholder">{scanResult.message || '扫描失败'}</div>
            ) : (
              <>
                <div className="dm-shader-filter-bar">
                  <div className="dm-shader-search">
                    <Search size={13} />
                    <input
                      type="text"
                      value={shaderQuery}
                      onChange={(e) => setShaderQuery(e.target.value)}
                      placeholder="筛选 Shader 名称或文件路径..."
                    />
                  </div>
                  <label className="dm-show-all-check">
                    <input
                      type="checkbox"
                      checked={showAllShaders}
                      onChange={(e) => setShowAllShaders(e.target.checked)}
                    />
                    <span>显示全部 ({scanResult.totalShaders})</span>
                  </label>
                </div>

                <div className="dm-shader-list">
                  {visibleShaders.length === 0 ? (
                    <div className="dm-shader-empty">
                      {scanResult.totalShaders === 0
                        ? '未在未加密资产中发现 Shader（可能为加密资源包，请优先使用动态去码）'
                        : '当前筛选下没有匹配的 Shader，可勾选「显示全部」手动排查'}
                    </div>
                  ) : (
                    visibleShaders.map((item) => {
                      const key = makeShaderKey(item);
                      const checked = selectedKeys.has(key);
                      return (
                        <label
                          key={key}
                          className={`dm-shader-item ${checked ? 'checked' : ''} ${
                            item.alreadyZero ? 'zeroed' : ''
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={item.alreadyZero}
                            onChange={() => toggleShaderSelection(item)}
                          />
                          <div className="dm-shader-info">
                            <div className="dm-shader-name-row">
                              <span className="dm-shader-name">{item.shaderName}</span>
                              {item.suggested && !item.alreadyZero && (
                                <span className="dm-shader-tag suggested">推荐</span>
                              )}
                              {item.alreadyZero && (
                                <span className="dm-shader-tag zeroed">已归零</span>
                              )}
                            </div>
                            <div className="dm-shader-meta">
                              {item.relPath} · {item.passCount} Pass
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </>
            )}

            <div className="modal-actions dm-footer-actions">
              {scanResult?.ok && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={Boolean(busyAction) || selectedKeys.size === 0}
                  onClick={() => void handleApplyStatic()}
                >
                  {busyAction === 'applyStatic' ? (
                    <>
                      <Loader2 size={14} className="spin" /> 正在修补...
                    </>
                  ) : (
                    `备份并修补 (${selectedKeys.size})`
                  )}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={Boolean(busyAction)}
                onClick={onClose}
              >
                关闭
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
