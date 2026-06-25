const fs = require("fs");
const os = require("os");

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

function extractSkillReferences(items = []) {
  const references = [];
  const seen = new Set();
  const pattern =
    /\[\$(.+?)\]\((.+?SKILL\.md)\)/gi;

  for (const item of items) {
    const text = extractText(item);
    let match;

    while ((match = pattern.exec(text)) !== null) {
      const reference = {
        name: match[1],
        path: match[2]
      };
      const key = `${reference.name}:${reference.path}`;

      if (!seen.has(key)) {
        seen.add(key);
        references.push(reference);
      }
    }

    pattern.lastIndex = 0;
  }

  return references;
}

function isWslRuntime({
  platform = process.platform,
  env = process.env,
  release = os.release()
} = {}) {
  return (
    platform === "linux" &&
    (
      Boolean(env.WSL_DISTRO_NAME) ||
      Boolean(env.WSL_INTEROP) ||
      /microsoft/i.test(release)
    )
  );
}

function getSkillPathCandidates(
  skillPath = "",
  runtime = {}
) {
  const decodedPath = skillPath.replace(/\\\\/g, "\\");
  const candidates = [skillPath, decodedPath];
  const windowsMatch = decodedPath.match(
    /^([a-zA-Z]):[\\/](.*)$/
  );

  if (windowsMatch && isWslRuntime(runtime)) {
    const drive = windowsMatch[1].toLowerCase();
    const remainder = windowsMatch[2]
      .replace(/\\/g, "/");
    const env = runtime.env || process.env;
    const mountRoot = (
      env.WSL_WINDOWS_MOUNT_ROOT || "/mnt"
    ).replace(/\/+$/, "");

    candidates.push(
      `${mountRoot}/${drive}/${remainder}`
    );
  }

  return [...new Set(candidates)];
}

function resolveSkillPath(skillPath = "", runtime = {}) {
  return getSkillPathCandidates(skillPath, runtime)
    .find(candidate => fs.existsSync(candidate)) || null;
}

function selectContextItems(items = [], recentLimit = 30) {
  if (items.length <= recentLimit) {
    return items;
  }

  const selectedIndexes = new Set();
  const recentStart = Math.max(
    0,
    items.length - recentLimit
  );

  for (let index = recentStart; index < items.length; index++) {
    selectedIndexes.add(index);
  }

  items.forEach((item, index) => {
    if (
      /\[\$.+?\]\(.+?SKILL\.md\)/i.test(
        extractText(item)
      )
    ) {
      selectedIndexes.add(index);
    }
  });

  return [...selectedIndexes]
    .sort((left, right) => left - right)
    .map(index => items[index]);
}

module.exports = {
  extractSkillReferences,
  extractText,
  getSkillPathCandidates,
  isWslRuntime,
  resolveSkillPath,
  selectContextItems,
  stripThink
};
