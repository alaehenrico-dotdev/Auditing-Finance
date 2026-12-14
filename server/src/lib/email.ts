/** A plain address: one @, no spaces, commas or angle brackets (so it cannot carry a second recipient). */
export const isEmail = (v: string) => v.length <= 255 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(v);
