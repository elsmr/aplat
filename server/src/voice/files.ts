/**
 * The model that `model.ts` needs, 402 MB. Parakeet Ultra of Moondream, made from Parakeet TDT 0.6B v3 of NVIDIA, turned into this form by Olicorne. CC BY 4.0.
 * In `server/`: `node src/voice/files.ts <file with the settings>` puts it beside the settings.
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const FROM = 'https://huggingface.co/Olicorne/parakeet-tdt-0.6b-v3-ultra-onnx/resolve/1024c48eabd5238be40858ec784ddd2c67ab0a5a'
export const FILES = [
  { name: 'encoder-model.w4a8.onnx', path: 'w4a8/encoder-model.w4a8.onnx', sha256: '500fe613585f866a9c96bfcea11219d3694eaf1f619e99e92ade788005fb8f35' },
  { name: 'decoder_joint-model.int8.onnx', path: 'int8/decoder_joint-model.int8.onnx', sha256: '667ffde2242a560923cba6bc7f69ef03d736f8a36ca9588f2e6f9fa818cf2fc1' },
  { name: 'nemo128.onnx', path: 'nemo128.onnx', sha256: 'a9fde1486ebfcc08f328d75ad4610c67835fea58c73ba57e3209a6f6cf019e9f' },
  { name: 'vocab.txt', path: 'vocab.txt', sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
] as const
/** Beside the file with the settings. */
export const speechFolderOf = (file: string) => `${file}.speech`

const ABOUT = `The model that turns speech into text, 402 MB: Parakeet Ultra.
By Moondream, from Parakeet TDT 0.6B v3 by NVIDIA, in this form by Olicorne. Licence: CC BY 4.0, https://creativecommons.org/licenses/by/4.0/
From ${FROM}`

const isRight = (bytes: Uint8Array, sha256: string) => createHash('sha256').update(bytes).digest('hex') === sha256

const fetchAll = async (folder: string) => {
  console.log(ABOUT)
  await mkdir(folder, { recursive: true })
  for (const { name, path, sha256 } of FILES) {
    const file = `${folder}/${name}`
    const known = await readFile(file).catch(() => null)
    if (known && isRight(known, sha256)) continue
    console.log(`Fetching ${name}`)
    const answer = await fetch(`${FROM}/${path}`)
    const bytes = new Uint8Array(await answer.arrayBuffer())
    if (!answer.ok || !isRight(bytes, sha256)) throw new Error(`${name} did not arrive as it should.`)
    await writeFile(`${file}.new`, bytes)
    await rename(`${file}.new`, file)
  }
  console.log(`It is in ${folder}. The keyboard has a key for it from the next time that it opens.`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await fetchAll(speechFolderOf(process.argv[2] ?? 'screens.json'))
