export async function loadCore() {
  const url = new URL("../wasm/ruang85.wasm", import.meta.url);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("Mesin Rust tidak ditemukan. Periksa isi folder wasm.");
  }
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
  const core = instance.exports;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  return (request) => {
    const bytes = encoder.encode(JSON.stringify(request));
    const pointer = core.prepare_request(bytes.length);
    new Uint8Array(core.memory.buffer, pointer, bytes.length).set(bytes);
    core.dispatch_request();

    const result = new Uint8Array(
      core.memory.buffer,
      core.response_pointer(),
      core.response_length(),
    );
    const envelope = JSON.parse(decoder.decode(result));
    if (envelope.error) throw new Error(envelope.error);
    return envelope.value;
  };
}
