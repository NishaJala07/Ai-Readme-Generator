const inspectButton = document.getElementById("inspectButton");
const repoName = document.getElementById("repoName");
const repoLink = document.getElementById("repoLink");
const status = document.getElementById("status");

const results = document.getElementById("results");
const fileCount = document.getElementById("fileCount");
const languageList = document.getElementById("languageList");
const importantFileList = document.getElementById("importantFileList");
const truncatedNotice = document.getElementById("truncatedNotice");

const generateReadmeButton = document.getElementById("generateReadmeButton");
const readmeSection = document.getElementById("readmeSection");
const readmePreview = document.getElementById("readmePreview");
const copyButton = document.getElementById("copyButton");
const copyStatus = document.getElementById("copyStatus");
const downloadButton = document.getElementById("downloadButton");

// Activity panel elements
const activity = document.getElementById("activity");
const activityIcon = document.getElementById("activityIcon");
const activityTitle = document.getElementById("activityTitle");
const activityMessage = document.getElementById("activityMessage");
const activityTimer = document.getElementById("activityTimer");

const API_URL = "http://127.0.0.1:8000";

let generatedReadme = "";
let currentRepository = "";
let generationStartedAt = 0;
let timerInterval = null;

// Show the animated spinner and start the elapsed-time counter.
function startActivity(title, message) {
  stopActivityTimer();
  generationStartedAt = Date.now();

  activity.hidden = false;
  activity.className = "activity";
  activityIcon.className = "activity-icon loading";
  activityIcon.replaceChildren();

  const spinner = document.createElement("span");
  spinner.className = "spinner";
  activityIcon.appendChild(spinner);

  activityTitle.textContent = title;
  activityMessage.textContent = message;
  updateElapsedTime();
  timerInterval = setInterval(updateElapsedTime, 1000);
}

function updateActivity(title, message) {
  activityTitle.textContent = title;
  activityMessage.textContent = message;
}

function updateElapsedTime() {
  if (!generationStartedAt) return;

  const elapsedSeconds = Math.floor((Date.now() - generationStartedAt) / 1000);
  const minutes = String(Math.floor(elapsedSeconds / 60)).padStart(2, "0");
  const seconds = String(elapsedSeconds % 60).padStart(2, "0");
  activityTimer.textContent = `${minutes}:${seconds}`;
}

function stopActivityTimer() {
  if (timerInterval !== null) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function finishActivity(state, title, message) {
  updateElapsedTime();
  stopActivityTimer();

  activity.hidden = false;
  activity.className = `activity ${state}`;
  activityIcon.className = `activity-icon ${state}`;
  activityIcon.textContent = state === "success" ? "✓" : "!";
  activityTitle.textContent = title;
  activityMessage.textContent = message;
}

function hideActivity() {
  stopActivityTimer();
  activity.hidden = true;
}

// Analyze the current GitHub repository
inspectButton.addEventListener("click", async () => {
  inspectButton.disabled = true;
  results.hidden = true;
  repoLink.hidden = true;
  status.textContent = "Analyzing repository...";

  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true
    });

    if (!tab?.url) {
      throw new Error("Could not read the current browser tab.");
    }

    const currentUrl = new URL(tab.url);

    if (currentUrl.hostname !== "github.com" || currentUrl.protocol !== "https:") {
      throw new Error("Please open a GitHub repository page first.");
    }

    const response = await fetch(`${API_URL}/repo-files`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ url: tab.url })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || "Repository analysis failed.");
    }

    currentRepository = data.repository_url;
    repoName.textContent = `${data.owner}/${data.repo}`;
    repoLink.href = data.repository_url;
    repoLink.hidden = false;

    fileCount.textContent = data.total_files ?? 0;
    languageList.replaceChildren();
    importantFileList.replaceChildren();

    const languages = Object.entries(data.languages || {})
      .sort((a, b) => b[1] - a[1]);

    if (languages.length === 0) {
      addListItem(languageList, "No recognized languages found.");
    } else {
      for (const [language, count] of languages) {
        addListItem(languageList, `${language}: ${count} files`);
      }
    }

    const importantFiles = data.important_files || [];

    if (importantFiles.length === 0) {
      addListItem(importantFileList, "No important files detected.");
    } else {
      for (const path of importantFiles.slice(0, 30)) {
        addListItem(importantFileList, path);
      }

      if (importantFiles.length > 30) {
        addListItem(importantFileList, `And ${importantFiles.length - 30} more files...`);
      }
    }

    truncatedNotice.hidden = !data.tree_truncated;
    results.hidden = false;

    // Clear the previous README when a new repository is analyzed.
    generatedReadme = "";
    readmePreview.textContent = "";
    readmeSection.hidden = true;
    copyButton.disabled = true;
    downloadButton.disabled = true;
    copyStatus.textContent = "";
    copyButton.textContent = "Copy README";
    copyButton.classList.remove("copied");

    status.textContent = data.message || "Analysis complete.";
  } catch (error) {
    console.error("Repository analysis error:", error);
    status.textContent = getErrorMessage(error);
  } finally {
    inspectButton.disabled = false;
  }
});

// Generate README using Gemini through your backend.
generateReadmeButton.addEventListener("click", async () => {
  generateReadmeButton.disabled = true;
  inspectButton.disabled = true;
  downloadButton.disabled = true;
  readmeSection.hidden = true;
  generatedReadme = "";

  startActivity("Preparing your README...", "Checking the current GitHub repository.");
  status.textContent = "Preparing README generation...";

  try {
    // Step 1: Get the repository URL.
    let repositoryUrl = currentRepository;

    if (!repositoryUrl) {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true
      });

      if (!tab?.url) {
        throw new Error("Could not read the current browser tab.");
      }

      const url = new URL(tab.url);

      if (url.hostname !== "github.com" || url.protocol !== "https:") {
        throw new Error("Please open a GitHub repository page first.");
      }

      repositoryUrl = tab.url;
    }

    // Step 2: Index the repository automatically.
    updateActivity("Indexing repository...", "Reading repository files and preparing project context.");
    status.textContent = "Indexing repository...";

    const indexResponse = await fetch(`${API_URL}/index-repo`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ url: repositoryUrl })
    });

    const indexData = await indexResponse.json();

    if (!indexResponse.ok) {
      throw new Error(indexData.detail || "Repository indexing failed.");
    }

    console.log("Repository indexing successful:", indexData);

    // Step 3: Generate the README.
    updateActivity("Generating README with Gemini...", "The AI is analyzing the indexed project and writing documentation.");
    status.textContent = "Generating README with Gemini...";

    const response = await fetch(`${API_URL}/generate-readme`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ url: repositoryUrl })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || "README generation failed.");
    }

    if (!data.readme || !data.readme.trim()) {
      throw new Error("The backend returned an empty README.");
    }

    // Step 4: Display the README.
    generatedReadme = data.readme;
    readmePreview.textContent = generatedReadme;
    readmeSection.hidden = false;
    copyButton.disabled = false;
    downloadButton.disabled = false;
    copyStatus.textContent = "";
    copyButton.textContent = "Copy README";
    copyButton.classList.remove("copied");

    status.textContent = "README generated successfully!";
    finishActivity(
      "success",
      "README generated successfully!",
      "Your README.md is ready to preview or download."
    );
  } catch (error) {
    console.error("README generation error:", error);
    const message = getErrorMessage(error);
    status.textContent = message;
    finishActivity("error", "README generation failed", message);
  } finally {
    generateReadmeButton.disabled = false;
    inspectButton.disabled = false;
  }
});

// Copy the complete generated README to the clipboard.
let copyFeedbackTimeout = null;

copyButton.addEventListener("click", async () => {
  if (!generatedReadme) {
    copyStatus.textContent = "Generate a README before copying.";
    return;
  }

  copyButton.disabled = true;
  copyStatus.textContent = "Copying README...";

  try {
    // The popup runs in a secure chrome-extension:// context.
    await navigator.clipboard.writeText(generatedReadme);

    copyButton.textContent = "Copied!";
    copyButton.classList.add("copied");
    copyStatus.textContent = "Complete README copied to clipboard.";

    if (copyFeedbackTimeout !== null) {
      clearTimeout(copyFeedbackTimeout);
    }
    copyFeedbackTimeout = setTimeout(() => {
      copyButton.textContent = "Copy README";
      copyButton.classList.remove("copied");
      copyFeedbackTimeout = null;
    }, 2000);
  } catch (error) {
    console.error("Clipboard copy error:", error);
    copyStatus.textContent = "Could not copy automatically. Please select the README text and copy it manually.";
  } finally {
    copyButton.disabled = false;
  }
});

// Download the generated README as a Markdown file.
downloadButton.addEventListener("click", () => {
  if (!generatedReadme) {
    status.textContent = "Generate a README before downloading.";
    return;
  }

  const blob = new Blob([generatedReadme], {
    type: "text/markdown;charset=utf-8"
  });

  const downloadUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = downloadUrl;
  link.download = "README.md";
  document.body.appendChild(link);
  link.click();
  link.remove();

  URL.revokeObjectURL(downloadUrl);
  status.textContent = "README.md download started.";
});

function addListItem(list, text) {
  const item = document.createElement("li");
  item.textContent = text;
  list.appendChild(item);
}

function getErrorMessage(error) {
  if (error.message === "Failed to fetch") {
    return "Cannot reach the backend. Check that the Python server is running.";
  }

  return error.message || "Something went wrong.";
}
