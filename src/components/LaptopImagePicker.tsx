"use client";
import { useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";

function compressImageToDataUrl(file: File, maxWidth = 800, quality = 0.75): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export default function LaptopImagePicker({
  value,
  onChange,
  label = "Upload image from laptop",
}: {
  value: string;
  onChange: (dataUrlOrPreset: string) => void;
  label?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const isCustomDataUrl = value.startsWith("data:image/");

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Please select a JPG, PNG, or WEBP image.");
      return;
    }
    try {
      const dataUrl = await compressImageToDataUrl(file);
      onChange(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process image.");
    } finally {
      e.target.value = "";
    }
  };

  return (
    <div className="laptop-image-picker" style={{ marginTop: 8 }}>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFile}
        style={{ display: "none" }}
      />
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn secondary"
          onClick={() => inputRef.current?.click()}
        >
          <ImagePlus size={15} />
          {label}
        </button>
        {isCustomDataUrl && (
          <>
            <img
              src={value}
              alt="Selected preview"
              style={{
                width: 56,
                height: 40,
                objectFit: "cover",
                borderRadius: 6,
                border: "1px solid var(--border, #e2e8f0)",
              }}
            />
            <button
              type="button"
              className="btn ghost"
              onClick={() => onChange("")}
              title="Remove uploaded image"
            >
              <Trash2 size={14} />
              Remove
            </button>
          </>
        )}
      </div>
      {error && (
        <div className="form-error" role="alert" style={{ marginTop: 6 }}>
          {error}
        </div>
      )}
    </div>
  );
}
