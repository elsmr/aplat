import { TOOLS } from '../server/src/commands.ts'
import type { ToolInput, ToolName, ToolOutput } from '../server/src/commands.ts'
import { read } from '../server/src/contract.ts'
import { askAplat, readLogin } from './login.ts'

export const needLogin = () => {
  const login = readLogin()
  if (!login) throw new Error('This needs your own Aplat. Type first: npx @elsmr/aplat login')
  return login
}

/** Does in Aplat what an agent does there with this tool. */
export const useTool = async <Name extends ToolName>(tool: Name, input: ToolInput<Name>): Promise<ToolOutput<Name>> => {
  const answer = await askAplat(needLogin(), `/computer/tools/${tool}`, { method: 'POST', body: JSON.stringify(input) })
  return read(TOOLS[tool].output, await answer.json()) as ToolOutput<Name>
}
