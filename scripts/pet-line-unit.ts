import { formatPetLine, parsePetsJson } from "../src/lib/pet-line-core.ts";

function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) {
    console.error(`FAIL ${name}\n  got:  ${JSON.stringify(got)}\n  want: ${JSON.stringify(want)}`);
    process.exitCode = 1;
  } else {
    console.log(`ok ${name}`);
  }
}

check("một bé mèo", formatPetLine([{ name: "Bobo", species: "cat" }]), "Mèo Bobo");
check("một bé chó", formatPetLine([{ name: "Kiki", species: "dog" }]), "Chó Kiki");
check("2 cùng loài", formatPetLine([{ name: "Bobo", species: "cat" }, { name: "Bibi", species: "cat" }]), "2 mèo (Bobo & Bibi)");
check("3 cùng loài", formatPetLine(["A", "B", "C"].map((n) => ({ name: n, species: "dog" }))), "3 chó (A, B & C)");
check("khác loài", formatPetLine([{ name: "Bobo", species: "cat" }, { name: "Kiki", species: "dog" }]), "Mèo Bobo, Chó Kiki");
check("không rõ loài", formatPetLine([{ name: "Bobo" }, { name: "Kiki", species: "other" }]), "Bobo, Kiki");
check("rỗng", formatPetLine([]), "");
check("gom không liền kề", formatPetLine([
  { name: "Bobo", species: "cat" },
  { name: "Kiki", species: "dog" },
  { name: "Bibi", species: "cat" },
]), "2 mèo (Bobo & Bibi), Chó Kiki");
check("parse json", parsePetsJson('[{"name":"Bobo","species":"cat"}]'), [{ name: "Bobo", species: "cat" }]);
check("parse rỗng", parsePetsJson(null), []);

if (process.exitCode) process.exit(1);
console.log("pet-line-unit ok");
