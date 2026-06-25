function formatLogData(data) {
  if (typeof data === "string") {
    return data;
  }

  try {
    return JSON.stringify(data, null, 2);
  } catch (error) {
    return `[unserializable log data: ${error.message}]`;
  }
}

function logStep(step, action, data) {
  console.log(`[STEP${step}] ${action}`);
  console.log("----------------------------");

  if (data !== undefined) {
    console.log(formatLogData(data));
  }

  console.log("----------------------------");
}

module.exports = {
  logStep
};
