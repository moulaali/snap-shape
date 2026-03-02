function openPopout() {
  chrome.windows.getCurrent((currentWindow) => {
    const width = Math.max(800, currentWindow?.width ?? 1200);
    const height = Math.max(600, currentWindow?.height ?? 800);
    const left = 0;
    const top = 0;

    chrome.windows.create(
      {
        url: chrome.runtime.getURL('popout.html'),
        type: 'popup',
        focused: true,
        left,
        top,
        width,
        height
      },
      () => {
        if (chrome.runtime.lastError) {
          console.warn('SnapShape: failed to open popout window:', chrome.runtime.lastError.message);
        }
      }
    );
  });
}

chrome.action.onClicked.addListener(() => {
  openPopout();
});

function extractBase64FromDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:([^;]+);base64,(.*)$/);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

function parseGeminiText(responseJson) {
  const text = responseJson?.candidates?.[0]?.content?.parts?.map((p) => p?.text).filter(Boolean).join('\n');
  return text || null;
}

function parseGeminiInlineImage(responseJson) {
  const parts = responseJson?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;

  for (const part of parts) {
    const inlineData = part?.inlineData;
    if (inlineData?.data && inlineData?.mimeType) {
      return {
        mimeType: inlineData.mimeType,
        base64: inlineData.data
      };
    }
  }

  return null;
}

async function handleAutocorrect(pngDataUrl) {
  const { geminiApiKey } = await chrome.storage.local.get({ geminiApiKey: '' });
  if (!geminiApiKey) {
    return { ok: false, error: 'Missing Gemini API key. Paste it in the toolbar and click Save.' };
  }

  const extracted = extractBase64FromDataUrl(pngDataUrl);
  if (!extracted) {
    return { ok: false, error: 'Invalid canvas image payload.' };
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro-image-preview:generateContent?key=${encodeURIComponent(
    geminiApiKey
  )}`;

  const prompt =
    'You are an image editing assistant. The user drew a rough sketch. Return a cleaned up, auto-corrected version of the drawing as an image. Keep the same content, just improve line quality, symmetry, and alignment. Return only the corrected image.';

  const body = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: extracted.mimeType,
              data: extracted.base64
            }
          }
        ]
      }
    ]
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const errorMessage = json?.error?.message || `Gemini request failed (${res.status})`;
    return { ok: false, error: errorMessage };
  }

  const img = parseGeminiInlineImage(json);
  if (img?.base64 && img?.mimeType) {
    return { ok: true, correctedPngDataUrl: `data:${img.mimeType};base64,${img.base64}` };
  }

  const text = parseGeminiText(json);
  if (text) return { ok: true, text };

  return { ok: false, error: 'Gemini response did not include an image.' };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return;

  if (message.type === 'SNAPSHAPE_OPEN_POPOUT') {
    openPopout();
    return;
  }

  if (message.type === 'SNAPSHAPE_GEMINI_AUTOCORRECT') {
    handleAutocorrect(message.pngDataUrl)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Auto-correct failed.' }));
    return true;
  }

  if (message.type === 'SNAPSHAPE_DOWNLOAD_DATA_URL') {
    const filename = typeof message.filename === 'string' && message.filename ? message.filename : 'snapshape-download';
    const url = typeof message.dataUrl === 'string' ? message.dataUrl : '';
    if (!url) {
      sendResponse({ ok: false, error: 'Missing download payload.' });
      return;
    }

    try {
      chrome.downloads.download(
        {
          url,
          filename,
          saveAs: false
        },
        (downloadId) => {
          if (chrome.runtime.lastError) {
            sendResponse({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          if (!downloadId) {
            sendResponse({ ok: false, error: 'Download failed.' });
            return;
          }
          sendResponse({ ok: true, downloadId });
        }
      );
      return true;
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || 'Download failed.' });
      return;
    }
  }
});
