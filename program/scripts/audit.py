#!/usr/bin/env python3
"""Checks that Twokey/Program.lean stays inside the part of Lean that lean-svm compiles faithfully.

    python3 scripts/audit.py [Twokey/Program.lean]

Two things outside that part have been compiled wrongly without an error, which would make the
deployed program differ from the one the proofs and tests are about:

* sum-like values with a payload (Option, Except, Sum, a custom inductive) passed through a branch;
* arithmetic on Nat, which lean-svm turns into wrapping 64-bit arithmetic.

So the program uses UInt64/UInt8 and SolanaM results only. Comments are ignored; `x.toNat`, which
only termination proofs use, is allowed.
"""
import re
import sys

RULES = [
    (re.compile(r"\b(Option|Except|Sum|some|none|inductive)\b"),
         "a sum-like value with a payload: lean-svm may drop the payload across a branch"),
    (re.compile(r"(?<![A-Za-z0-9_.])Nat\b"),
         "Nat: lean-svm compiles its arithmetic as wrapping 64-bit arithmetic"),
]


def strip_comments(src: str) -> str:
    out, depth, i = [], 0, 0
    while i < len(src):
        two = src[i:i + 2]
        if two == "/-":
            depth += 1; out.append("  "); i += 2
        elif two == "-/" and depth:
            depth -= 1; out.append("  "); i += 2
        elif depth == 0 and two == "--":
            end = src.find("\n", i); end = len(src) if end < 0 else end
            out.append(" " * (end - i)); i = end
        else:
            out.append(src[i] if depth == 0 or src[i] == "\n" else " "); i += 1
    return "".join(out)


def main() -> None:
    path = sys.argv[1] if len(sys.argv) > 1 else "Twokey/Program.lean"
    bad = 0
    for n, line in enumerate(strip_comments(open(path).read()).split("\n"), 1):
        for rx, why in RULES:
            for m in rx.finditer(line):
                print(f"{path}:{n}: `{m.group(0)}`: {why}")
                bad += 1
    if bad:
        sys.exit(1)
    print(f"{path}: only constructs lean-svm compiles faithfully")


if __name__ == "__main__":
    main()
