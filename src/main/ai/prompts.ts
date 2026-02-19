// =============================================================================
// AI Prompt Templates — Used by all providers for hotspot detection and flow mapping.
// =============================================================================

/**
 * Build the prompt for Phase 1: Hotspot Detection.
 * Sent alongside screenshot images to identify all clickable UI elements.
 */
export function buildHotspotPrompt(screenNames: string[]): string {
  return `You are a UI analysis expert. Analyze the provided screenshot(s) and identify ALL clickable/interactive UI elements.

For each screenshot, identify: buttons, links, navigation items, tabs, input fields, cards, icons, menu items, dropdown triggers, and any other elements a user would click or tap.

Return a JSON object with this exact structure:
{
  "hotspots": [
    {
      "label": "descriptive label for the element",
      "bbox": [x1, y1, x2, y2],
      "confidence": 0.95
    }
  ]
}

Rules for bounding boxes:
- All coordinates are NORMALIZED to 0-1 range (0 = top-left, 1 = bottom-right)
- Format: [x1, y1, x2, y2] where (x1,y1) is top-left corner and (x2,y2) is bottom-right corner
- x1 must be less than x2, y1 must be less than y2
- Be precise — the box should tightly wrap the clickable element

Rules for labels:
- Use concise, descriptive labels (e.g., "Settings button", "Home nav link", "Search input")
- Include the type of element in the label

Rules for confidence:
- 1.0 = clearly a clickable element (obvious button, link)
- 0.7-0.9 = likely clickable (card, icon that might be a button)
- 0.3-0.6 = possibly clickable (ambiguous elements)
- Below 0.3 = don't include

The screenshots are named: ${screenNames.join(', ')}

Return ONLY the JSON object, no other text.`;
}

/**
 * Build the prompt for Phase 2: Flow Mapping.
 * Determines which hotspot on which screen navigates to which other screen.
 */
export function buildFlowPrompt(
  screenNames: string[],
  hotspotSummary: ScreenHotspotSummary[]
): string {
  const summaryText = hotspotSummary
    .map(
      (s) =>
        `Screen "${s.screenName}": ${s.hotspotLabels.length > 0 ? s.hotspotLabels.join(', ') : '(no hotspots detected)'}`
    )
    .join('\n');

  return `You are a UI navigation expert. Given a set of app screens and their detected interactive elements, determine the navigation flows between screens.

Available screens:
${screenNames.map((name) => `- "${name}"`).join('\n')}

Detected interactive elements per screen:
${summaryText}

For each interactive element, determine which screen it would navigate to when clicked. Consider:
- Button labels and their likely targets (e.g., "Settings" button → Settings screen)
- Navigation bars and tab bars (each item typically navigates to its named screen)
- Back buttons navigate to the previous logical screen
- Cards and list items may navigate to detail screens
- Some elements don't navigate (e.g., input fields, toggles) — skip these

Return a JSON object with this exact structure:
{
  "flows": [
    {
      "hotspotLabel": "exact label of the hotspot",
      "sourceScreenName": "exact name of the screen containing the hotspot",
      "targetScreenName": "exact name of the target screen",
      "confidence": 0.9,
      "reasoning": "brief explanation of why this mapping makes sense"
    }
  ]
}

Rules:
- Only include flows where you're reasonably confident (confidence >= 0.3)
- sourceScreenName and targetScreenName must exactly match one of the available screen names
- hotspotLabel must exactly match one of the detected hotspot labels for that screen
- Don't create flows for non-navigational elements (inputs, toggles, sliders)

Return ONLY the JSON object, no other text.`;
}

export interface ScreenHotspotSummary {
  screenName: string;
  hotspotLabels: string[];
}
