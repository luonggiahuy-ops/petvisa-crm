/** Kiểm tra soạn tin "Xin hồ sơ" và lọc hình thức đi. */
import { formatDateVN, formatRequestMessage, parseTravelModes } from "../src/lib/checklist-format.ts";

let failed = 0;
function check(name: string, ok: boolean) {
  if (ok) console.log("PASS ", name);
  else {
    failed += 1;
    console.log("FAIL ", name);
  }
}

const msg = formatRequestMessage({
  customer_name: "Nguyễn Ba mẹ",
  pet_name: "Mochi",
  destination_name: "Canada",
  items: [
    { label: "Hộ chiếu của ba mẹ (bản chụp)", guidance: "Chụp trang thông tin, rõ chữ." },
    { label: "Sổ tiêm của bé", due_days_before_flight: 10, due_date: "2026-12-20" },
  ],
});
check("co ten ba me, be, nuoc den, Petvisa", /ba mẹ Nguyễn Ba mẹ/.test(msg) && msg.includes("bé Mochi") && msg.includes("Canada") && msg.includes("Petvisa"));
check("co huong dan va moc ngay", msg.includes("Chụp trang thông tin") && msg.includes("20/12/2026"));
check("khong tu ngu cam", !/(an toàn|đảm bảo|bảo đảm|100%)/.test(msg));
check("formatDateVN", formatDateVN("2026-01-05") === "05/01/2026");
const greet = formatRequestMessage({ customer_name: "Ba mẹ Canada Smoke", pet_name: "Maple", destination_name: "Canada", items: [{ label: "Hộ chiếu" }] });
check("khong lap ba me", greet.startsWith("Kính gửi Ba mẹ Canada Smoke,") && !greet.startsWith("Kính gửi ba mẹ Ba mẹ"));


const empty = formatRequestMessage({ customer_name: "A", pet_name: "B", destination_name: "Hoa Kỳ", items: [] });
check("khong con giay to", empty.includes("không còn giấy tờ") && empty.includes("Petvisa"));

check("parse modes all", parseTravelModes("") === null && parseTravelModes("all") === null);
check("parse modes list", parseTravelModes("petc, cargo, no") === "petc,cargo");

console.log(failed ? `\nFAIL ${failed}` : "\nUnit checklist: all pass");
if (failed) process.exit(1);
