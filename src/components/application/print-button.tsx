"use client";

export function PrintButton({ label = "Print this confirmation" }: { label?: string }) {
  return (
    <button type="button" className="btn-primary print-hide" onClick={() => window.print()}>
      {label}
    </button>
  );
}
