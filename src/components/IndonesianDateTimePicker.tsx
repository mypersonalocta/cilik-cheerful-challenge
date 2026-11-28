import React, { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { formatIdDate, formatIdTime } from "@/lib/date-format";
import { ChevronDown } from "lucide-react";

interface IndonesianDateTimePickerProps {
  label: string;
  value: string; // ISO string format "YYYY-MM-DDTHH:mm"
  onChange: (value: string) => void;
  required?: boolean;
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));

function getLocalTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function IndonesianDateTimePicker({
  label,
  value,
  onChange,
  required = false,
}: IndonesianDateTimePickerProps) {
  const [open, setOpen] = useState(false);

  // Parsing value "YYYY-MM-DDTHH:mm"
  const datePart = value ? value.slice(0, 10) : "";
  const timePart = value ? value.slice(11, 16) : "";
  const [currentHour = "08", currentMinute = "00"] = timePart ? timePart.split(":") : ["08", "00"];

  const selectedDate = datePart ? new Date(`${datePart}T00:00:00`) : undefined;

  const handleSelectDay = (day: Date | undefined) => {
    if (!day) return;
    const y = day.getFullYear();
    const m = String(day.getMonth() + 1).padStart(2, "0");
    const d = String(day.getDate()).padStart(2, "0");
    const newDateStr = `${y}-${m}-${d}`;
    onChange(`${newDateStr}T${currentHour}:${currentMinute}`);
  };

  const handleHourChange = (newHour: string) => {
    const d = datePart || getLocalTodayDateStr();
    onChange(`${d}T${newHour}:${currentMinute}`);
  };

  const handleMinuteChange = (newMinute: string) => {
    const d = datePart || getLocalTodayDateStr();
    onChange(`${d}T${currentHour}:${newMinute}`);
  };

  // Label tampilan dalam 1 input: misal "15 Nov 2026, 08.00 WIB"
  const displayLabel = value
    ? `${formatIdDate(datePart, false)}, ${formatIdTime(value)} WIB`
    : "";

  return (
    <div className="space-y-1">
      <span className="block text-xs font-semibold">{label}</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="mt-1 flex w-full items-center justify-between rounded-xl border-2 border-input bg-background px-3.5 py-2.5 text-left text-sm font-semibold outline-none transition focus:border-ring hover:bg-muted/30 cursor-pointer"
          >
            <span className={displayLabel ? "text-foreground" : "text-muted-foreground font-normal"}>
              {displayLabel || "-- Pilih Tanggal & Waktu --"}
            </span>
            <ChevronDown className="h-4 w-4 text-muted-foreground opacity-70 transition-transform duration-200" />
          </button>
        </PopoverTrigger>

        <PopoverContent className="w-auto p-4 rounded-3xl border-2 border-border bg-card shadow-2xl space-y-3 z-50" align="start">
          {/* Kalender Pemilih Tanggal */}
          <div className="border-b pb-3">
            <Calendar
              mode="single"
              selected={selectedDate}
              onSelect={handleSelectDay}
              initialFocus
            />
          </div>

          {/* Pemilih Waktu (WIB) */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
              <span>Waktu Ujian (24 Jam)</span>
              <span className="bg-primary/10 text-primary px-2 py-0.5 rounded-md text-[11px]">WIB</span>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex-1">
                <label className="text-[10px] text-muted-foreground block font-semibold mb-0.5">Jam</label>
                <select
                  value={currentHour}
                  onChange={(e) => handleHourChange(e.target.value)}
                  className="w-full rounded-xl border-2 border-input bg-background px-2.5 py-2 text-center text-sm font-extrabold outline-none focus:border-ring"
                >
                  {HOURS.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>

              <span className="font-extrabold text-base pt-3.5">:</span>

              <div className="flex-1">
                <label className="text-[10px] text-muted-foreground block font-semibold mb-0.5">Menit</label>
                <select
                  value={currentMinute}
                  onChange={(e) => handleMinuteChange(e.target.value)}
                  className="w-full rounded-xl border-2 border-input bg-background px-2.5 py-2 text-center text-sm font-extrabold outline-none focus:border-ring"
                >
                  {!MINUTES.includes(currentMinute) && currentMinute && (
                    <option value={currentMinute}>{currentMinute}</option>
                  )}
                  {MINUTES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Tombol Simpan / Tutup Popover */}
          <button
            type="button"
            onClick={() => {
              if (!datePart) {
                const todayStr = getLocalTodayDateStr();
                onChange(`${todayStr}T${currentHour}:${currentMinute}`);
              }
              setOpen(false);
            }}
            className="w-full rounded-xl bg-primary text-primary-foreground py-2 text-xs font-bold transition hover:opacity-90"
          >
            Selesai Memilih
          </button>
        </PopoverContent>
      </Popover>

      {/* Input hidden untuk validasi HTML5 form jika required */}
      {required && (
        <input
          type="text"
          value={value}
          required
          tabIndex={-1}
          className="sr-only"
          onChange={() => { }}
        />
      )}
    </div>
  );
}
