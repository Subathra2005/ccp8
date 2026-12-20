import { useState } from "react";
interface Props {
  label: string;
  multiple?: boolean;
  loading: boolean;
  onSubmit: (files: File[]) => void;
}
export default function FileUpload({
  label,
  multiple = false,
  loading,
  onSubmit,
}: Props) {
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  return (
    <section className="card shadow-sm mb-4">
      <div className="card-body p-4">
        <h2 className="h4">{label}</h2>
        <p>
          {multiple
            ? "Select up to 10 student PDFs for the same approved key."
            : "Include questions, answers, marks and any step-wise split. Handwriting is welcome."}{" "}
          {multiple ? "PDF only · 10 MiB per file · up to 30 pages per PDF." : "Structured TXT (1 MiB) is read locally on the server. PDF (up to 30 pages), JPG or PNG (10 MiB) goes to Gemini for conversion."}
        </p>
        <label className="form-label" htmlFor={multiple ? "sheets" : "key"}>
          {multiple ? "Student answer sheets" : "Teacher answer key"}
        </label>
        <input
          id={multiple ? "sheets" : "key"}
          className="form-control"
          type="file"
          accept={multiple ? "application/pdf,.pdf" : "text/plain,.txt,.pdf,.png,.jpg,.jpeg"}
          multiple={multiple}
          disabled={loading}
          onChange={(e) => {
            const chosen = Array.from(e.target.files || []);
            setFiles([]);
            setError("");
            if (
              chosen.length > (multiple ? 10 : 1) ||
              chosen.some(
                (f) =>
                  multiple ? (f.type !== "application/pdf" || f.size > 10 * 1024 * 1024) : (!/\.(txt|pdf|png|jpe?g)$/i.test(f.name) || f.size > (/\.txt$/i.test(f.name) ? 1 : 10) * 1024 * 1024),
              )
            ) {
              setError("Select files of the required type within the stated limits.");
              e.target.value = "";
              return;
            }
            setFiles(chosen);
          }}
        />
        <ul className="mt-3">
          {files.map((f, i) => (
            <li key={`${i}-${f.name}`}>
              {f.name} ({(f.size / 1024 / 1024).toFixed(2)} MiB)
            </li>
          ))}
        </ul>
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <button
          className="btn btn-primary"
          disabled={!files.length || loading}
          onClick={() => onSubmit(files)}
        >
          {loading
            ? "Processing…"
            : multiple
              ? "Evaluate answer sheets"
              : "Read answer key"}
        </button>
      </div>
    </section>
  );
}
