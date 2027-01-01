declare module 'pinyin-match/es/traditional.js' {
  const PinyinMatch: {
    match(input: string, keys: string): [number, number] | false;
  };
  export default PinyinMatch;
}
