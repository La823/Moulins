"use client";

// The product page's Media tab: images (visual aid, hide, delete — each a
// labelled button, delete asks first), the card thumbnail, audio (record or
// upload) and PDF documents. Everything here saves as you go, apart from the
// main form's Save bar.

import { useEffect, useRef, useState } from "react";
import { AudioLines, EyeOff, Eye, FileText, ImagePlus, Loader2, Mic, Square, Star, Trash2, Upload, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Btn, Card } from "@/components/admin/ui/kit";
import ProductThumbnailCard from "@/components/admin/ProductThumbnailCard";

async function upload(file, endpoint) {
  const { upload_url, key } = await apiFetch(endpoint, { method: "POST", body: JSON.stringify({ filename: file.name }) });
  await fetch(upload_url, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
  return key;
}

// p: the loaded product; onReload: fetch it again (images, docs, audio, thumb);
// say: the page's toast; confirm: the page's confirm dialog.
export default function MediaTab({ id, p, onReload, say, confirm }) {
  const [images, setImages] = useState(p.images || []);
  const [busy, setBusy] = useState("");
  // a reload brings fresh images: take them
  const [src, setSrc] = useState(p.images);
  if (src !== p.images) {
    setSrc(p.images);
    setImages(p.images || []);
  }

  const patchImg = (imgId, patch) => setImages((xs) => xs.map((x) => (x.id === imgId ? { ...x, ...patch } : x)));

  const addImages = async (files) => {
    if (!files.length) return;
    setBusy("images");
    try {
      for (let i = 0; i < files.length; i++) {
        const key = await upload(files[i], "/admin/products/upload-url");
        await apiFetch(`/admin/products/${id}/images`, { method: "POST", body: JSON.stringify({ image_key: key, sort_order: images.length + i }) });
      }
      say(`${files.length} image${files.length === 1 ? "" : "s"} added.`);
      await onReload();
      // the first image's card thumbnail is made in the background
      if (!p.thumb_url) setTimeout(onReload, 4000);
    } catch (e) {
      say(e.message || "Could not add the images", true);
    } finally {
      setBusy("");
    }
  };

  const toggle = async (img, field, path) => {
    const v = !img[field];
    patchImg(img.id, { [field]: v });
    try {
      await apiFetch(`/admin/products/images/${img.id}/${path}`, { method: "PATCH", body: JSON.stringify({ [field]: v }) });
    } catch (e) {
      patchImg(img.id, { [field]: !v });
      say(e.message || "Could not change the image", true);
    }
  };

  const removeImg = (img) =>
    confirm({
      title: "Delete this image?",
      body: "It goes from the product, the app and any visual-aid slideshow. To keep it but stop showing it, hide it instead.",
      confirm: "Delete image",
      tone: "danger",
      run: async () => {
        try {
          await apiFetch(`/admin/products/images/${img.id}`, { method: "DELETE" });
          setImages((xs) => xs.filter((x) => x.id !== img.id));
          say("Image deleted.");
          onReload();
        } catch (e) {
          say(e.message || "Could not delete it", true);
        }
      },
    });

  const firstImageKey = images.find((img) => !img.hidden)?.image_key || "";

  return (
    <div className="grid lg:grid-cols-[1fr_340px] gap-5 items-start">
      <div className="space-y-5">
        <Card title="Images" icon={ImagePlus} actions={<span className="text-[12px] text-gray-500">Saves as you go · the first one is the main image</span>}>
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
            {images.map((img, i) => (
              <div key={img.id} className={`rounded-xl border overflow-hidden bg-white ${img.visual_aid ? "border-teal-400 ring-2 ring-teal-100" : "border-gray-200"}`}>
                <div className="relative aspect-square bg-gray-50">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.image_url} alt="" className={`size-full object-cover ${img.hidden ? "opacity-40 grayscale" : ""}`} />
                  <div className="absolute top-2 left-2 flex gap-1">
                    {i === 0 && !img.hidden && <span className="px-1.5 h-5 rounded bg-navy-900/85 text-white text-[11px] font-medium flex items-center">Main</span>}
                    {img.visual_aid && <span className="px-1.5 h-5 rounded bg-teal-600 text-white text-[11px] font-medium flex items-center gap-1"><Star className="size-3 fill-current" /> Visual aid</span>}
                    {img.hidden && <span className="px-1.5 h-5 rounded bg-gray-900/85 text-white text-[11px] font-medium flex items-center gap-1"><EyeOff className="size-3" /> Hidden</span>}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-1 px-1.5 py-1.5 border-t border-gray-100">
                  <button type="button" onClick={() => toggle(img, "visual_aid", "visual-aid")} title="Use in partners' slideshow presentations"
                    className={`inline-flex items-center gap-1 h-7 px-2 rounded-md text-[12px] font-medium ${img.visual_aid ? "bg-teal-50 text-teal-700" : "text-gray-600 hover:bg-gray-100"}`}>
                    <Star className={`size-3.5 ${img.visual_aid ? "fill-current" : ""}`} /> Visual aid
                  </button>
                  <span className="flex">
                    <button type="button" onClick={() => toggle(img, "hidden", "hidden")} title={img.hidden ? "Show in the app" : "Hide from the app"}
                      className="size-7 rounded-md flex items-center justify-center text-gray-500 hover:bg-gray-100 hover:text-gray-900">
                      {img.hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                    </button>
                    <button type="button" onClick={() => removeImg(img)} title="Delete image"
                      className="size-7 rounded-md flex items-center justify-center text-gray-500 hover:bg-red-50 hover:text-red-600">
                      <Trash2 className="size-4" />
                    </button>
                  </span>
                </div>
              </div>
            ))}
            <label className={`aspect-square rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-1.5 text-[13px] cursor-pointer ${busy === "images" ? "border-indigo-300 text-indigo-700 bg-indigo-50/40" : "border-gray-300 text-gray-500 hover:border-gray-400 hover:text-gray-800"}`}>
              {busy === "images" ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-5" />}
              {busy === "images" ? "Uploading…" : "Add images"}
              <input type="file" accept="image/*" multiple className="hidden" disabled={!!busy}
                onChange={(e) => { const fs = Array.from(e.target.files); e.target.value = ""; addImages(fs); }} />
            </label>
          </div>
        </Card>
        <AudioCard id={id} url={p.audio_url} onReload={onReload} say={say} confirm={confirm} />
      </div>
      <div className="space-y-5">
        <ProductThumbnailCard productId={id} thumbUrl={p.thumb_url || ""} sourceKey={p.thumb_source_key || ""} firstImageKey={firstImageKey} onChange={() => onReload()} />
        <DocsCard id={id} docs={p.documents || []} onReload={onReload} say={say} confirm={confirm} />
      </div>
    </div>
  );
}

function AudioCard({ id, url, onReload, say, confirm }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [rec, setRec] = useState(false);
  const [secs, setSecs] = useState(0);
  const [busy, setBusy] = useState(false);
  const recorder = useRef(null);
  const chunks = useRef([]);
  const timer = useRef(null);
  useEffect(() => () => clearInterval(timer.current), []);

  const pick = (f) => {
    setFile(f);
    setPreview(URL.createObjectURL(f));
  };
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size > 0 && chunks.current.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = r.mimeType || "audio/webm";
        const blob = new Blob(chunks.current, { type });
        pick(new File([blob], `recording-${Date.now()}.${type.includes("ogg") ? "ogg" : "webm"}`, { type: blob.type }));
      };
      r.start();
      recorder.current = r;
      setRec(true);
      setSecs(0);
      timer.current = setInterval(() => setSecs((s) => s + 1), 1000);
    } catch {
      say("Could not use the microphone", true);
    }
  };
  const stop = () => {
    recorder.current?.stop();
    recorder.current = null;
    clearInterval(timer.current);
    setRec(false);
  };
  const setAudio = async (key) => {
    setBusy(true);
    try {
      await apiFetch(`/admin/products/${id}/audio`, { method: "PUT", body: JSON.stringify({ file_key: key }) });
      setFile(null);
      setPreview(null);
      await onReload();
      say(key ? "Audio saved." : "Audio removed.");
    } catch (e) {
      say(e.message || "Could not save the audio", true);
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    setBusy(true);
    try {
      await setAudio(await upload(file, "/admin/products/document-upload-url"));
    } catch (e) {
      say(e.message || "Could not upload the audio", true);
      setBusy(false);
    }
  };
  const mmss = `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;

  return (
    <Card title="Audio" icon={AudioLines} actions={<span className="text-[12px] text-gray-500">Partners can play it in the app</span>}>
      {url && !preview && (
        <div className="flex items-center gap-3 mb-3">
          <audio controls src={url} className="flex-1 h-10" />
          <Btn size="sm" variant="danger" icon={Trash2} disabled={busy}
            onClick={() => confirm({ title: "Remove the audio?", body: "Partners will no longer hear it in the app.", confirm: "Remove audio", tone: "danger", run: () => setAudio("") })}>
            Remove
          </Btn>
        </div>
      )}
      {preview && (
        <div className="rounded-lg bg-amber-50/60 ring-1 ring-amber-200 p-3 mb-3">
          <audio controls src={preview} className="w-full h-10" />
          <div className="flex items-center justify-between mt-2">
            <span className="text-[13px] text-amber-800">Not saved yet{url ? " — it will replace the current audio" : ""}.</span>
            <span className="flex gap-2">
              <Btn size="sm" icon={X} disabled={busy} onClick={() => { setFile(null); setPreview(null); }}>Discard</Btn>
              <Btn size="sm" variant="primary" busy={busy} onClick={save}>Save audio</Btn>
            </span>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Btn icon={rec ? Square : Mic} onClick={rec ? stop : start} disabled={busy}
          className={rec ? "!bg-red-600 !text-white !border-red-600" : ""}>
          {rec ? `Stop · ${mmss}` : url ? "Record new" : "Record"}
        </Btn>
        <label className="inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-gray-300 bg-white text-[14px] font-medium text-gray-800 hover:bg-gray-50 cursor-pointer">
          <Upload className="size-4" /> Upload a file
          <input type="file" accept="audio/*" className="hidden" onChange={(e) => { if (e.target.files?.[0]) pick(e.target.files[0]); e.target.value = ""; }} />
        </label>
      </div>
    </Card>
  );
}

function DocsCard({ id, docs, onReload, say, confirm }) {
  const [busy, setBusy] = useState(false);
  const add = async (file) => {
    setBusy(true);
    try {
      const key = await upload(file, "/admin/products/document-upload-url");
      await apiFetch(`/admin/products/${id}/documents`, { method: "POST", body: JSON.stringify({ name: file.name.replace(/\.pdf$/i, ""), file_key: key }) });
      await onReload();
      say("Document added.");
    } catch (e) {
      say(e.message || "Could not add the document", true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Documents" icon={FileText} actions={<span className="text-[12px] text-gray-500">PDFs, shown in the app</span>}>
      {docs.length === 0 && <p className="text-[13px] text-gray-500 mb-3">No documents.</p>}
      <div className="space-y-1.5 mb-3">
        {docs.map((d) => (
          <div key={d.id} className="flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2">
            <FileText className="size-4 text-gray-400 shrink-0" />
            <a href={d.file_url} target="_blank" rel="noopener noreferrer" className="flex-1 min-w-0 truncate text-[14px] text-indigo-700 hover:underline">{d.name}</a>
            <button type="button" title="Remove document" className="p-1 rounded text-gray-400 hover:text-red-600"
              onClick={() => confirm({
                title: `Remove ${d.name}?`, confirm: "Remove", tone: "danger",
                run: async () => {
                  try {
                    await apiFetch(`/admin/products/documents/${d.id}`, { method: "DELETE" });
                    await onReload();
                    say("Document removed.");
                  } catch (e) {
                    say(e.message || "Could not remove it", true);
                  }
                },
              })}>
              <Trash2 className="size-4" />
            </button>
          </div>
        ))}
      </div>
      <label className={`inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-gray-300 bg-white text-[13px] font-medium text-gray-800 hover:bg-gray-50 cursor-pointer ${busy ? "opacity-50 pointer-events-none" : ""}`}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} Add a PDF
        <input type="file" accept=".pdf" className="hidden" onChange={(e) => { if (e.target.files?.[0]) add(e.target.files[0]); e.target.value = ""; }} />
      </label>
    </Card>
  );
}
