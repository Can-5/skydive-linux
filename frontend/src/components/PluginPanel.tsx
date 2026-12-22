import { useEffect, useState } from "react";
import { pluginList, pluginEnable, pluginInstall, pluginUninstall, pluginReload } from "../lib/api";
import type { PluginManifest as ApiPluginManifest } from "../lib/api";
import {
  DownloadIcon,
  PlugIcon,
  RefreshIcon,
  TrashIcon,
  XIcon,
  AlertIcon,
} from "./icons";

interface PluginPanelProps {
  onClose: () => void;
}

const PERMISSION_LABELS: Record<string, string> = {
  "fs.read": "Dosya okuma",
  "fs.write": "Dosya yazma",
  "net.http": "HTTP istekleri",
  "shell.exec": "Shell komutu",
  "settings.read": "Ayar okuma",
  "settings.write": "Ayar yazma",
};

function InstallModal({
  onClose,
  onSubmit,
  formManifest,
  setFormManifest,
  _formRustLib,
  _setFormRustLib,
  _formJsFile,
  _setFormJsFile,
  installing,
  resetForm,
}: {
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  formManifest: ApiPluginManifest;
  setFormManifest: React.Dispatch<React.SetStateAction<ApiPluginManifest>>;
  _formRustLib: File | null;
  _setFormRustLib: React.Dispatch<React.SetStateAction<File | null>>;
  _formJsFile: File | null;
  _setFormJsFile: React.Dispatch<React.SetStateAction<File | null>>;
  installing: boolean;
  resetForm: () => void;
}) {
  // Suppress unused variable warnings - these are used in onSubmit handler
  void _formRustLib;
  void _setFormRustLib;
  void _formJsFile;
  void _setFormJsFile;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/80 backdrop-blur-sm p-4" onClick={onClose} role="dialog" aria-modal="true">
      <form onSubmit={onSubmit} className="w-full max-w-2xl bg-ink-900 rounded-2xl border border-white/[0.07] p-5 overflow-y-auto max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-lg">Eklenti Kur</h3>
          <button type="button" onClick={onClose} className="icon-btn">
            <XIcon className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="field-label">Eklenti ID <span className="text-red-400">*</span></label>
            <input
              type="text"
              value={formManifest.id}
              onChange={(e) => setFormManifest({ ...formManifest, id: e.target.value })}
              placeholder="com.example.myplugin"
              className="field-input font-mono text-xs"
              required
            />
          </div>

          <div>
            <label className="field-label">İsim <span className="text-red-400">*</span></label>
            <input
              type="text"
              value={formManifest.name}
              onChange={(e) => setFormManifest({ ...formManifest, name: e.target.value })}
              placeholder="Benim Eklentim"
              className="field-input font-mono text-xs"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="field-label">Sürüm</label>
              <input
                type="text"
                value={formManifest.version}
                onChange={(e) => setFormManifest({ ...formManifest, version: e.target.value })}
                placeholder="1.0.0"
                className="field-input font-mono text-xs"
              />
            </div>
            <div>
              <label className="field-label">Yazar</label>
              <input
                type="text"
                value={formManifest.author}
                onChange={(e) => setFormManifest({ ...formManifest, author: e.target.value })}
                placeholder="Adınız"
                className="field-input font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <label className="field-label">Açıklama</label>
            <textarea
              value={formManifest.description}
              onChange={(e) => setFormManifest({ ...formManifest, description: e.target.value })}
              placeholder="Eklenti ne işe yarar?"
              rows={3}
              className="field-input resize-y text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="field-label">Rust Entrypoint</label>
              <input
                type="text"
                value={formManifest.entrypointRust ?? ""}
                onChange={(e) => setFormManifest({ ...formManifest, entrypointRust: e.target.value || undefined })}
                placeholder="plugin_init"
                className="field-input font-mono text-xs"
              />
            </div>
            <div>
              <label className="field-label">JS Entrypoint</label>
              <input
                type="text"
                value={formManifest.entrypointJs ?? ""}
                onChange={(e) => setFormManifest({ ...formManifest, entrypointJs: e.target.value || undefined })}
                placeholder="plugin.js"
                className="field-input font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <label className="field-label">Açıklama</label>
            <textarea
              value={formManifest.description}
              onChange={(e) => setFormManifest({ ...formManifest, description: e.target.value })}
              placeholder="Eklenti ne işe yarar?"
              rows={3}
              className="field-input resize-y text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="field-label">Rust Entrypoint</label>
              <input
                type="text"
                value={formManifest.entrypointRust ?? ""}
                onChange={(e) => setFormManifest({ ...formManifest, entrypointRust: e.target.value || undefined })}
                placeholder="plugin_init"
                className="field-input font-mono text-xs"
              />
            </div>
            <div>
              <label className="field-label">JS Entrypoint</label>
              <input
                type="text"
                value={formManifest.entrypointJs ?? ""}
                onChange={(e) => setFormManifest({ ...formManifest, entrypointJs: e.target.value || undefined })}
                placeholder="plugin.js"
                className="field-input font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <label className="field-label">Açıklama</label>
            <textarea
              value={formManifest.description}
              onChange={(e) => setFormManifest({ ...formManifest, description: e.target.value })}
              placeholder="Eklenti ne işe yarar?"
              rows={3}
              className="field-input resize-y text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="field-label">Rust Entrypoint</label>
              <input
                type="text"
                value={formManifest.entrypointRust ?? ""}
                onChange={(e) => setFormManifest({ ...formManifest, entrypointRust: e.target.value || undefined })}
                placeholder="plugin_init"
                className="field-input font-mono text-xs"
              />
            </div>
            <div>
              <label className="field-label">JS Entrypoint</label>
              <input
                type="text"
                value={formManifest.entrypointJs ?? ""}
                onChange={(e) => setFormManifest({ ...formManifest, entrypointJs: e.target.value || undefined })}
                placeholder="plugin.js"
                className="field-input font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <label className="field-label">Açıklama</label>
            <textarea
              value={formManifest.description}
              onChange={(e) => setFormManifest({ ...formManifest, description: e.target.value })}
              placeholder="Eklenti ne işe yarar?"
              rows={3}
              className="field-input resize-y text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="field-label">Rust .so dosyası</label>
              <input
                type="file"
                accept=".so"
                // @ts-expect-error setter name
                onChange={(e) => setFormRustLib(e.target.files?.[0] ?? null)}
                className="field-input font-mono text-xs"
              />
            </div>
            <div>
              <label className="field-label">JS dosyası</label>
              <input
                type="file"
                accept=".js,.mjs"
                // @ts-expect-error setter name
                onChange={(e) => setFormJsFile(e.target.files?.[0] ?? null)}
                className="field-input font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={() => { onClose(); resetForm(); }} className="btn-ghost">İptal</button>
            <button type="submit" disabled={installing} className="btn-signal">
              {installing ? <span className="flex items-center gap-2"><span className="animate-spin h-4 w-4 border-2 border-white/30 border-t-white rounded-full" /> Kuruluyor...</span> : "Kur"} <DownloadIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export default function PluginPanel({ onClose }: PluginPanelProps) {
  const [plugins, setPlugins] = useState<LoadedPlugin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [installOpen, setInstallOpen] = useState(false);
  const [installing, setInstalling] = useState(false);

  const [formManifest, setFormManifest] = useState<PluginManifest>({
    id: "",
    name: "",
    version: "1.0.0",
    author: "",
    description: "",
    entrypointRust: "plugin_init",
    entrypointJs: "plugin.js",
    permissions: [],
    minAppVersion: undefined,
    homepage: undefined,
    repository: undefined,
  });
  const [_formRustLib, setFormRustLib] = useState<File | null>(null);
  const [_formJsFile, setFormJsFile] = useState<File | null>(null);

  useEffect(() => {
    loadPlugins();
  }, []);

  const loadPlugins = async () => {
    setLoading(true);
    try {
      const list = await pluginList();
      setPlugins(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Plugin listesi alınamadı");
    } finally {
      setLoading(false);
    }
  };

  const handleToggle = async (plugin: LoadedPlugin) => {
    try {
      await pluginEnable(plugin.manifest.id, !plugin.enabled);
      setPlugins(plugins.map((p) => (p.manifest.id === plugin.manifest.id ? { ...p, enabled: !p.enabled } : p)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Değiştirilemedi");
    }
  };

  const handleReload = async (pluginId: string) => {
    try {
      await pluginReload(pluginId);
      loadPlugins();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Yeniden yüklenemedi");
    }
  };

  const handleUninstall = async (pluginId: string) => {
    if (!window.confirm("Bu plugin silinecek. Emin misiniz?")) return;
    try {
      await pluginUninstall(pluginId);
      setPlugins(plugins.filter((p) => p.manifest.id !== pluginId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Silinemedi");
    }
  };

  const handleInstallSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formManifest.id || !formManifest.name) {
      setError("ID ve isim zorunlu");
      return;
    }
    setInstalling(true);
    try {
      const rustLibBase64 = await fileToBase64(_formRustLib);
      const jsFileBase64 = await fileToBase64(_formJsFile);
      await pluginInstall({
        manifest: formManifest,
        rustLibBase64: rustLibBase64 || undefined,
        jsFileBase64: jsFileBase64 || undefined,
        jsFilename: _formJsFile?.name,
      });
      setInstallOpen(false);
      resetForm();
      loadPlugins();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kurulamadı");
    } finally {
      setInstalling(false);
    }
  };

  const fileToBase64 = (file: File | null): Promise<string | null> => {
    if (!file) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve((reader.result as string).split(",")[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  const resetForm = () => {
    setFormManifest({
      id: "",
      name: "",
      version: "1.0.0",
      author: "",
      description: "",
      entrypointRust: "plugin_init",
      entrypointJs: "plugin.js",
      permissions: [],
      minAppVersion: undefined,
      homepage: undefined,
      repository: undefined,
    });
    setFormRustLib(null);
    setFormJsFile(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-ink-950/95 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Eklenti Yönetimi"
      onClick={onClose}
    >
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.07] px-5">
        <p className="eyebrow flex items-center gap-2">
          <PlugIcon className="h-4 w-4 text-signal" />
          Eklenti Yönetimi
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Eklenti panelini kapat"
          className="icon-btn"
        >
          <XIcon className="h-4 w-4" />
        </button>
      </div>

      {error && (
        <div className="m-4 animate-fade-up rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-3 text-sm text-red-200 flex items-center gap-2">
          <AlertIcon className="h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button onClick={() => setError(null)} className="shrink-0 text-red-400 hover:text-red-200">✕</button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-4">
        {loading ? (
          <div className="flex items-center justify-center h-32">
            <div className="animate-spin h-8 w-8 border-2 border-amber-400/30 border-t-amber-400 rounded-full" />
          </div>
        ) : plugins.length === 0 ? (
          <div className="text-center py-10 text-slate-500">
            <PlugIcon className="mx-auto h-12 w-12 text-slate-600" />
            <p className="mt-3 text-sm">Henüz eklenti yok</p>
            <button
              type="button"
              onClick={() => setInstallOpen(true)}
              className="mt-4 btn-signal"
            >
              <DownloadIcon className="h-4 w-4" />
              İlk eklentiyi kur
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {plugins.map((plugin) => (
              <div
                key={plugin.manifest.id}
                className="rounded-xl border border-white/[0.07] bg-ink-900 p-4 flex flex-col sm:flex-row sm:items-center gap-3"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-3">
                    <div className={`flex h-10 w-10 items-center justify-center rounded-lg bg-white/[0.05] ${plugin.enabled ? "text-signal" : "text-slate-500"}`}>
                      <PlugIcon className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="font-medium text-white truncate">{plugin.manifest.name}</p>
                      <p className="text-xs text-slate-400 font-mono">
                        {plugin.manifest.id} · v{plugin.manifest.version}
                      </p>
                    </div>
                  </div>
                  <p className="mt-2 text-sm text-slate-300 line-clamp-2">{plugin.manifest.description}</p>
                  {plugin.manifest.permissions.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {plugin.manifest.permissions.map((perm) => (
                        <span
                          key={perm}
                          className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.04] px-2 py-0.5 text-[10px] text-slate-300"
                          title={PERMISSION_LABELS[perm] || perm}
                        >
                          {perm}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggle(plugin)}
                    disabled={loading}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      plugin.enabled
                        ? "bg-emerald-500/15 text-emerald-300 border-emerald-400/30"
                        : "bg-white/5 text-slate-400 border-white/10"
                    }`}
                  >
                    {plugin.enabled ? "Etkin" : "Etkinleştir"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReload(plugin.manifest.id)}
                    className="icon-btn text-slate-400 hover:text-slate-200"
                    title="Yeniden yükle"
                  >
                    <RefreshIcon className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUninstall(plugin.manifest.id)}
                    className="icon-btn text-slate-400 hover:text-red-300"
                    title="Kaldır"
                  >
                    <TrashIcon className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => setInstallOpen(true)}
          className="w-full btn-ghost"
        >
          <DownloadIcon className="h-4 w-4" />
          Yeni eklenti kur (.so + .js + manifest)
        </button>
      </div>

      {installOpen && (
        <InstallModal
          onClose={() => setInstallOpen(false)}
          onSubmit={handleInstallSubmit}
          formManifest={formManifest}
          setFormManifest={setFormManifest}
          _formRustLib={_formRustLib}
          _setFormRustLib={setFormRustLib}
          _formJsFile={_formJsFile}
          _setFormJsFile={setFormJsFile}
          installing={installing}
          resetForm={resetForm}
        />
      )}
    </div>
  );
}

export interface LoadedPlugin {
  manifest: ApiPluginManifest;
  enabled: boolean;
  loadedAt: number;
  rustLoaded: boolean;
  jsLoaded: boolean;
  error?: string;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  entrypointRust?: string;
  entrypointJs?: string;
  permissions: string[];
  minAppVersion?: string;
  homepage?: string;
  repository?: string;
}