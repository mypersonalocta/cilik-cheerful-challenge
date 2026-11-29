import { describe, it, expect, vi } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import { useState } from "react";
import { MathEditable } from "@/components/MathEditable";

function ControlledMultiline({ initial = "" }: { initial?: string }) {
  const [val, setVal] = useState(initial);
  return (
    <MathEditable
      multiline
      rows={3}
      value={val}
      onChange={setVal}
      placeholder="Ketik pertanyaan..."
    />
  );
}

describe("MathEditable", () => {
  it("selalu merender textarea asli tanpa toggle blink dan tetap fokus saat diketik", () => {
    const { getByPlaceholderText } = render(<ControlledMultiline />);
    const textarea = getByPlaceholderText("Ketik pertanyaan...") as HTMLTextAreaElement;
    expect(textarea.tagName).toBe("TEXTAREA");

    textarea.focus();
    expect(document.activeElement).toBe(textarea);

    fireEvent.change(textarea, { target: { value: "Hitung 3/2a" } });
    expect(textarea.value).toBe("Hitung 3/2a");
    expect(document.activeElement).toBe(textarea);
  });

  it("menampilkan pratinjau KaTeX langsung saat mengetik pecahan atau LaTeX, dan sembunyi untuk teks biasa", () => {
    const { getByPlaceholderText, queryByText, container } = render(<ControlledMultiline />);
    const textarea = getByPlaceholderText("Ketik pertanyaan...") as HTMLTextAreaElement;

    fireEvent.change(textarea, { target: { value: "Siapa presiden pertama Indonesia?" } });
    expect(queryByText("Pratinjau Tampilan")).toBeNull();

    fireEvent.change(textarea, { target: { value: "Berapa hasil 3/2a?" } });
    expect(queryByText("Pratinjau Tampilan")).not.toBeNull();
    expect(container.querySelector(".katex")).not.toBeNull();
  });

  it("tombol a/b mengubah teks pecahan terseleksi menjadi format LaTeX eksplisit", () => {
    const { getByPlaceholderText, getByText } = render(<ControlledMultiline initial="3/2a" />);
    const textarea = getByPlaceholderText("Ketik pertanyaan...") as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(0, 4);

    fireEvent.click(getByText("a/b"));
    expect(textarea.value).toBe("$\\frac{3}{2a}$");
  });

  it("menekan Enter di input opsi (single-line) tidak memicu submit form ganda", () => {
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    const { getByPlaceholderText } = render(
      <form onSubmit={onSubmit}>
        <MathEditable value="Opsi A" onChange={() => {}} placeholder="Opsi A" />
        <button type="submit">Simpan</button>
      </form>
    );

    const input = getByPlaceholderText("Opsi A") as HTMLInputElement;
    expect(input.tagName).toBe("INPUT");

    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    input.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

