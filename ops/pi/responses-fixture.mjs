// Real Pi SDK stream fixtures. These describe provider input, not production wire code.
export const responseEvent = (event) => `data: ${JSON.stringify(event)}\n\n`;

export function responsesTextStream(text = "Hello", { status = "completed", reason, omitTerminal = false } = {}) {
  const item = { type: "message", id: "msg_fixture", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] };
  return responseEvent({ type: "response.created", response: { id: "resp_fixture", status: "in_progress" } })
    + responseEvent({ type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } })
    + responseEvent({ type: "response.output_text.delta", output_index: 0, content_index: 0, delta: text })
    + responseEvent({ type: "response.output_item.done", output_index: 0, item })
    + (omitTerminal ? "" : responseEvent({ type: status === "incomplete" ? "response.incomplete" : "response.completed", response: { id: "resp_fixture", status, output: [item], ...(reason ? { incomplete_details: { reason } } : {}) } }));
}

export function responsesToolStream(name, args) {
  const item = { type: "function_call", id: "fc_fixture", call_id: "call_fixture", name, arguments: JSON.stringify(args), status: "completed" };
  return responseEvent({ type: "response.created", response: { id: "resp_tool", status: "in_progress" } })
    + responseEvent({ type: "response.output_item.added", output_index: 0, item: { ...item, arguments: "" } })
    + responseEvent({ type: "response.function_call_arguments.delta", output_index: 0, delta: item.arguments })
    + responseEvent({ type: "response.output_item.done", output_index: 0, item })
    + responseEvent({ type: "response.completed", response: { id: "resp_tool", status: "completed", output: [item] } });
}
