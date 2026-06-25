function extractText(message) {
  if (!Array.isArray(message.content)) {
    return "";
  }

  return message.content
    .filter(part =>
      ["input_text", "output_text", "text"]
        .includes(part.type)
    )
    .map(part => part.text || "")
    .join("\n")
    .trim();
}

function stripThink(text = "") {
  const endThink = text.lastIndexOf("</think>");

  if (endThink >= 0) {
    return text.substring(endThink + 8).trim();
  }

  return text;
}

module.exports = {
  extractText,
  stripThink
};
