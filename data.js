/* Mock chart data for the Hematology Triage Copilot POC.
 * In production this comes from the backend (read-only from Epic). */
window.HT_DATA = (function () {
  var TODAY = "Thu, Dec 3, 2026";
  var TODAY_ISO = "2026-12-03";
  var STAGES = ["Received","Awaiting / Pending","Sent to scheduling","Scheduled","Declined","Canceled"];
  /* Triage statuses, same list as the Excel tracker, each mapped to a stage */
  var STATUSES = [
    ["RN Received","Received"],
    ["Awaiting Triager Response","Awaiting / Pending"],
    ["Pending eConsult Order","Awaiting / Pending"],
    ["Sent to Scheduling","Sent to scheduling"],
    ["Appointment Scheduled/ Follow-up Needed","Scheduled"],
    ["Appointment Scheduled/ Complete","Scheduled"],
    ["Declined- Rerouted","Declined"],
    ["Declined- External Referral","Declined"],
    ["Declined- RN Triager","Declined"],
    ["Declined- MD Triager","Declined"],
    ["Consult Canceled- No Referring Follow-Up","Canceled"],
    ["Consult Canceled- Declined eConsult Recommendation","Canceled"],
    ["Consult Canceled- Financial/ PAR Denial/ MAP Plan","Canceled"],
    ["Consult Canceled- Other","Canceled"],
    ["Consult Canceled- Already getting care elsewhere","Canceled"]
  ];
  var DECISIONS = [{"id":"f2f","l":"Accept F2F"},{"id":"econ","l":"Accept eConsult"},{"id":"delay","l":"Delay for labs"},{"id":"reroute","l":"Reroute to malignant heme"},{"id":"md","l":"Triage with MD"},{"id":"decline","l":"Decline"}];
  var ALGOS = {
    "thrombo": {
      "name": "Thrombocytopenia",
      "ver": "Rule set 2026.04 · effective 01/13/2026"
    },
    "leuko": {
      "name": "Leukocytosis",
      "ver": "Rule set 2026.04 · effective 10/20/2025"
    },
    "clot": {
      "name": "Thrombosis / clotting disorder",
      "ver": "Rule set 2026.04 · effective 02/10/2026"
    }
  };
  /* CSV columns: same fields as the Excel Active tab */
  var COLS = [["Last name","last"],["First name","first"],["MRN","mrn"],["Referring MD","refMd"],["Referring specialty","spec"],["Internal / external","src"],["Indication","ind"],["Clinical question","q"],["Consult type","type"],["Referral received","recv"],["Urgency flag","urg"],["AI decision","aiLabel"],["Triage decision","decLabel"],["Triage status","status"],["Triager","triager"],["Notes","notes"]];
  var PATIENTS = [
    {
      "id": "ramirez",
      "last": "Ramirez",
      "first": "Elena",
      "mrn": "4482190",
      "age": 58,
      "sex": "F",
      "src": "Internal",
      "facility": "Family Medicine, Scottsdale",
      "refMd": "Anita Patel, MD",
      "spec": "Family Medicine",
      "algo": "thrombo",
      "ind": "Thrombocytopenia",
      "q": "Platelets down from 142 to 38 over 6 months. Please evaluate.",
      "dx": "D69.6 Thrombocytopenia, unspecified",
      "order": "Ambulatory referral to Hematology",
      "type": "Face-to-face",
      "recv": "2026-12-03",
      "urg": "PLT 38",
      "status": "RN Received",
      "lastNote": "11/25 office visit: denies bleeding, bruising or new medications. Repeat CBC today shows platelets 38, down from 41.",
      "labs": [
        "Platelets 142 (06/02) → 88 (09/14) → 41 (11/04) → 38 (11/25) ×10⁹/L",
        "Hgb 12.8 g/dL, ANC 3.1 ×10⁹/L (11/25)",
        "Peripheral smear 11/18: no platelet clumping"
      ],
      "ai": {
        "d": "md",
        "label": "Triage with MD (Dr. Padrnos)",
        "short": "MD triage",
        "rec": "Awaiting Triager Response",
        "summary": "Isolated thrombocytopenia, now 38 and falling, with clumping excluded on smear. Internal referrals with PLT under 50 go to MD triage with Dr. Padrnos by info request before a visit is booked.",
        "rule": "Internal · PLT < 50 → triage with MD (Padrnos) by info request",
        "providers": [
          "MD triager: Dr. Padrnos",
          "If accepted after MD triage: Shah, Harris, Northfelt or Padrnos"
        ],
        "excl": "None for this indication",
        "prereq": [
          {
            "item": "Repeat CBC confirming count",
            "code": "—",
            "st": "Met",
            "src": "CBC 11/04, 11/25"
          },
          {
            "item": "Peripheral smear (clumping excluded)",
            "code": "—",
            "st": "Met",
            "src": "Pathology 11/18"
          }
        ],
        "plan": "Send info request to Dr. Padrnos for MD triage. Hold scheduling until the MD triage response.",
        "irs": [
          {
            "to": "Leslie Padrnos, MD (MD triager)",
            "subj": "MD triage request — Elena Ramirez, PLT 38",
            "body": "Dr. Padrnos,\n\nRequesting MD triage for a new internal referral. 58-year-old woman with isolated thrombocytopenia, platelets 142 → 38 ×10⁹/L over 6 months (latest 11/25). Hgb 12.8, ANC 3.1. Smear 11/18 without clumping. No bleeding reported.\n\nReferring: Anita Patel, MD (Family Medicine).\n\nPlease advise on urgency and visit type.\n\n[Triager name], RN"
          }
        ]
      },
      "docs": [
        {
          "id": "d1",
          "type": "Referral order",
          "title": "Ambulatory referral to Hematology",
          "date": "12/03/2026",
          "author": "A. Patel, MD",
          "pre": "Reason for referral: thrombocytopenia.",
          "hl": "Platelets down from 142 to 38 over 6 months.",
          "post": "Please evaluate."
        },
        {
          "id": "d2",
          "type": "Progress note",
          "title": "Family Medicine office visit",
          "date": "11/25/2026",
          "author": "A. Patel, MD",
          "pre": "Seen for follow-up of abnormal labs.",
          "hl": "Denies bleeding, bruising, petechiae, or new medications.",
          "post": "Referring to hematology."
        },
        {
          "id": "d3",
          "type": "Lab result",
          "title": "CBC with differential",
          "date": "11/25/2026",
          "author": "Laboratory",
          "pre": "WBC 6.0, Hgb 12.8, ANC 3.1.",
          "hl": "Platelets 38 ×10⁹/L (L). Prior 41 on 11/04.",
          "post": ""
        },
        {
          "id": "d4",
          "type": "Pathology",
          "title": "Peripheral smear review",
          "date": "11/18/2026",
          "author": "Hematopathology",
          "pre": "Red cells normocytic, normochromic.",
          "hl": "Platelets decreased; no platelet clumping identified.",
          "post": "Correlate clinically."
        }
      ]
    },
    {
      "id": "ahmed",
      "last": "Ahmed",
      "first": "Farah",
      "mrn": "5527014",
      "age": 34,
      "sex": "F",
      "src": "External",
      "facility": "Valley Community Clinic (outside)",
      "refMd": "Grace Liu, MD",
      "spec": "Internal Medicine",
      "algo": "thrombo",
      "ind": "Thrombocytopenia (ITP suspected)",
      "q": "New petechiae, PLT 24. Likely ITP — please see.",
      "dx": "D69.3 Immune thrombocytopenic purpura",
      "order": "External referral (faxed)",
      "type": "Face-to-face",
      "recv": "2026-12-02",
      "urg": "ITP · PLT 24",
      "status": "RN Received",
      "lastNote": "11/30: two days of petechiae on lower legs, no mucosal bleeding. PLT 24, Hgb 13.4, WBC 6.2. No splenomegaly on exam.",
      "labs": [
        "Platelets 24 ×10⁹/L (11/30)",
        "Hgb 13.4 g/dL, WBC 6.2 ×10⁹/L (11/30)",
        "Smear: no clumping, large platelets"
      ],
      "ai": {
        "d": "f2f",
        "label": "Accept F2F, urgent (ITP)",
        "short": "F2F · urgent",
        "rec": "Sent to Scheduling",
        "summary": "Suspected ITP: petechiae, isolated thrombocytopenia (PLT 24) and no clumping on smear. ITP with PLT under 30 is urgent, and ITP has been open to external referrals since 10/20/2025.",
        "rule": "External · ITP suspected · PLT < 30 → F2F, urgent",
        "providers": [
          "1st: Harris or Shah",
          "2nd: Padrnos or Northfelt"
        ],
        "excl": "No Kusne",
        "prereq": [
          {
            "item": "Smear negative for clumping",
            "code": "—",
            "st": "Met",
            "src": "Outside smear 11/30"
          },
          {
            "item": "No splenomegaly documented",
            "code": "—",
            "st": "Met",
            "src": "Referral note"
          },
          {
            "item": "Outside records received",
            "code": "—",
            "st": "Missing",
            "src": "Media tab"
          }
        ],
        "plan": "Accept urgent F2F with Harris or Shah. Request outside records before the visit.",
        "irs": [
          {
            "to": "Grace Liu, MD (Valley Community Clinic)",
            "subj": "Records request — Farah Ahmed",
            "body": "Dr. Liu,\n\nThank you for the referral. Hematology has accepted Ms. Ahmed for an urgent visit. Please send her recent CBCs, the 11/30 smear report and her medication list before the appointment.\n\nIf she develops bleeding before her visit, please direct her to the emergency department.\n\n[Triager name], RN"
          }
        ],
        "sched": {
          "visit": "New patient, face-to-face. Urgent.",
          "prov": "1st Harris or Shah; 2nd Padrnos or Northfelt. No Kusne.",
          "timing": "Next urgent slot",
          "labs": "None required before visit"
        }
      },
      "docs": [
        {
          "id": "d1",
          "type": "Referral order",
          "title": "External referral to Hematology",
          "date": "12/02/2026",
          "author": "G. Liu, MD",
          "pre": "New onset petechiae.",
          "hl": "PLT 24. Likely ITP — please see.",
          "post": ""
        },
        {
          "id": "d2",
          "type": "Outside lab",
          "title": "CBC and smear (outside)",
          "date": "11/30/2026",
          "author": "Valley Community Clinic",
          "pre": "Hgb 13.4, WBC 6.2.",
          "hl": "Platelets 24 ×10⁹/L. Smear: no clumping; large platelets.",
          "post": ""
        }
      ]
    },
    {
      "id": "larsen",
      "last": "Larsen",
      "first": "Margaret",
      "mrn": "6619052",
      "age": 71,
      "sex": "F",
      "src": "Internal",
      "facility": "Family Medicine, Phoenix",
      "refMd": "Ricardo Diaz, MD",
      "spec": "Family Medicine",
      "algo": "thrombo",
      "ind": "Thrombocytopenia",
      "q": "Mild thrombocytopenia, PLT 92 and stable. Cause?",
      "dx": "D69.6 Thrombocytopenia, unspecified",
      "order": "Ambulatory referral to Hematology",
      "type": "Face-to-face",
      "recv": "2026-12-01",
      "urg": "",
      "status": "RN Received",
      "lastNote": "11/20: incidental PLT 92, previously 101 in May. No bleeding. Not on anticoagulants.",
      "labs": [
        "Platelets 101 (05/12) → 92 (11/20) ×10⁹/L"
      ],
      "ai": {
        "d": "f2f",
        "label": "Accept F2F",
        "short": "F2F",
        "rec": "Sent to Scheduling",
        "summary": "Stable mild thrombocytopenia (PLT 92–101) without bleeding, ITP features, or chemotherapy or radiation history. Internal PLT 50–150 is accepted face-to-face with Shah, Harris, Northfelt or Padrnos.",
        "rule": "Internal · PLT 50–150 → F2F with Shah, Harris, Northfelt, Padrnos",
        "providers": [
          "Any of: Shah, Harris, Northfelt, Padrnos"
        ],
        "excl": "None",
        "prereq": [],
        "plan": "Accept F2F next available; send to scheduling.",
        "irs": [],
        "sched": {
          "visit": "New patient, face-to-face. Routine.",
          "prov": "Shah, Harris, Northfelt or Padrnos",
          "timing": "Next available",
          "labs": "None required before visit"
        }
      },
      "docs": [
        {
          "id": "d1",
          "type": "Referral order",
          "title": "Ambulatory referral to Hematology",
          "date": "12/01/2026",
          "author": "R. Diaz, MD",
          "pre": "Incidental finding on annual labs.",
          "hl": "PLT 92, stable from 101 in May. No bleeding, no oncology history.",
          "post": "Cause?"
        }
      ]
    },
    {
      "id": "nguyen",
      "last": "Nguyen",
      "first": "Thomas",
      "mrn": "3920417",
      "age": 66,
      "sex": "M",
      "src": "Internal",
      "facility": "Internal Medicine, Scottsdale",
      "refMd": "Karen Brooks, MD",
      "spec": "Internal Medicine",
      "algo": "leuko",
      "ind": "Leukocytosis (lymphocytosis)",
      "q": "ALC 6.2, asymptomatic. Concern for CLL?",
      "dx": "D72.820 Lymphocytosis",
      "order": "eConsult to Hematology",
      "type": "eConsult",
      "recv": "2026-12-02",
      "urg": "",
      "status": "RN Received",
      "lastNote": "11/28: routine physical; ALC 6.2, WBC 11.4. No lymphadenopathy, night sweats or weight loss.",
      "labs": [
        "WBC 11.4, ALC 6.2 ×10⁹/L (11/28)",
        "ANC 4.3, Hgb 14.1, PLT 214"
      ],
      "ai": {
        "d": "delay",
        "label": "Delay — need flow cytometry",
        "short": "Delay · flow",
        "rec": "Awaiting Triager Response",
        "summary": "Isolated lymphocytosis (ALC 6.2). The leukocytosis tree delays triage until peripheral blood flow cytometry results: abnormal reroutes to malignant heme, normal is accepted F2F with any classic provider.",
        "rule": "Internal · lymphocytosis → delay for flow cytometry",
        "providers": [
          "After flow: normal → any classic; abnormal → malignant heme triage"
        ],
        "excl": "None",
        "prereq": [
          {
            "item": "Peripheral blood flow cytometry",
            "code": "—",
            "st": "Missing",
            "src": "Labs"
          },
          {
            "item": "CBC with differential",
            "code": "—",
            "st": "Met",
            "src": "CBC 11/28"
          }
        ],
        "plan": "Hold triage. Request flow cytometry from the referring provider; re-run rules when it results.",
        "irs": [
          {
            "to": "Karen Brooks, MD",
            "subj": "Lab request before hematology triage — Thomas Nguyen",
            "body": "Dr. Brooks,\n\nThank you for the referral. Before we can complete triage, please order peripheral blood flow cytometry for lymphocytosis.\n\nWe will finish triage as soon as it results. If it is abnormal, the referral will be routed to our malignant hematology team.\n\n[Triager name], RN"
          }
        ]
      },
      "docs": [
        {
          "id": "d1",
          "type": "Referral order",
          "title": "eConsult to Hematology",
          "date": "12/02/2026",
          "author": "K. Brooks, MD",
          "pre": "Routine physical.",
          "hl": "ALC 6.2, asymptomatic. Concern for CLL?",
          "post": ""
        },
        {
          "id": "d2",
          "type": "Lab result",
          "title": "CBC with differential",
          "date": "11/28/2026",
          "author": "Laboratory",
          "pre": "WBC 11.4 (H).",
          "hl": "Lymphocytes, absolute 6.2 ×10⁹/L (H).",
          "post": "ANC 4.3, eos 0.2, mono 0.6, baso 0.05."
        }
      ]
    },
    {
      "id": "brennan",
      "last": "Brennan",
      "first": "Kathleen",
      "mrn": "7741026",
      "age": 49,
      "sex": "F",
      "src": "Internal",
      "facility": "Rheumatology, Scottsdale",
      "refMd": "Sarah Morgan, MD",
      "spec": "Rheumatology",
      "algo": "leuko",
      "ind": "Leukocytosis (neutrophilia)",
      "q": "WBC 14.2 on prednisone 20 mg. Needs heme work-up?",
      "dx": "D72.829 Elevated WBC count",
      "order": "Ambulatory referral to Hematology",
      "type": "Face-to-face",
      "recv": "2026-12-01",
      "urg": "",
      "status": "Pending eConsult Order",
      "statusBy": "M. Ruiz, RN",
      "statusAt": "12/01 2:10 PM",
      "lastNote": "11/24: RA flare; prednisone increased to 20 mg on 11/10. WBC 14.2, ANC 11.0.",
      "labs": [
        "WBC 14.2, ANC 11.0 ×10⁹/L (11/24)"
      ],
      "ai": {
        "d": "econ",
        "label": "Accept eConsult",
        "short": "eConsult",
        "rec": "Pending eConsult Order",
        "summary": "Neutrophilia (ANC 11.0) on prednisone 20 mg. The tree sends neutrophilia to eConsult with a repeat CBC with differential and smear within one week. Per the 02/25/2026 update, consider offering face-to-face instead.",
        "rule": "Internal · neutrophilia → eConsult; repeat CBC w/diff and smear within 1 week",
        "providers": [
          "Any classic (eConsult slot first)"
        ],
        "excl": "None",
        "prereq": [
          {
            "item": "Repeat CBC with differential (within 1 week)",
            "code": "—",
            "st": "Missing",
            "src": "Labs"
          },
          {
            "item": "Peripheral smear (within 1 week)",
            "code": "—",
            "st": "Missing",
            "src": "Labs"
          }
        ],
        "plan": "Accept eConsult in a dedicated eConsult slot; request repeat CBC with differential and smear within 1 week.",
        "irs": [
          {
            "to": "Sarah Morgan, MD",
            "subj": "Lab request — Kathleen Brennan",
            "body": "Dr. Morgan,\n\nHematology has accepted this referral as an eConsult. Please order a repeat CBC with differential and a peripheral smear within the next week so results are available for the review.\n\n[Triager name], RN"
          }
        ],
        "sched": {
          "visit": "eConsult",
          "prov": "Any classic hematologist",
          "timing": "Dedicated eConsult slot; consult slot only if unused 72 h prior",
          "labs": "Repeat CBC w/diff and smear within 1 week"
        }
      },
      "docs": [
        {
          "id": "d1",
          "type": "Referral order",
          "title": "Ambulatory referral to Hematology",
          "date": "12/01/2026",
          "author": "S. Morgan, MD",
          "pre": "RA on prednisone, increased to 20 mg 11/10.",
          "hl": "WBC 14.2, ANC 11.0.",
          "post": "Needs heme work-up?"
        }
      ]
    },
    {
      "id": "okafor",
      "last": "Okafor",
      "first": "James",
      "mrn": "2287614",
      "age": 62,
      "sex": "M",
      "src": "Internal",
      "facility": "Cardiology, Phoenix",
      "refMd": "Lin Chen, MD",
      "spec": "Cardiology",
      "algo": "leuko",
      "ind": "Leukocytosis (basophilia)",
      "q": "Basophils 0.4, WBC 12.8 on pre-procedure labs. Please evaluate.",
      "dx": "D72.824 Basophilia",
      "order": "Ambulatory referral to Hematology",
      "type": "Face-to-face",
      "recv": "2026-11-30",
      "urg": "",
      "status": "RN Received",
      "lastNote": "11/22: incidental basophilia on pre-procedure labs. No splenomegaly.",
      "labs": [
        "WBC 12.8, basophils 0.4 ×10⁹/L (11/22)"
      ],
      "ai": {
        "d": "delay",
        "label": "Delay — repeat CBC, smear, BCR/ABL1",
        "short": "Delay · labs",
        "rec": "Awaiting Triager Response",
        "summary": "Basophilia in a 62-year-old. The tree delays triage for a repeat CBC with differential and smear within one week, plus BCR/ABL1 reflex for patients over 50. Abnormal BCR/ABL reroutes to the MPN team; normal goes to eConsult.",
        "rule": "Internal · basophilia · age > 50 → delay for labs incl. BCR/ABL1 (LAB105254)",
        "providers": [
          "After labs: normal → eConsult (any classic); abnormal → MPN team"
        ],
        "excl": "None",
        "prereq": [
          {
            "item": "CBC with differential (within 1 week)",
            "code": "—",
            "st": "Missing",
            "src": "Labs"
          },
          {
            "item": "Peripheral smear (within 1 week)",
            "code": "—",
            "st": "Missing",
            "src": "Labs"
          },
          {
            "item": "BCR/ABL1 reflex, qual/quant",
            "code": "LAB105254",
            "st": "Missing",
            "src": "Labs"
          }
        ],
        "plan": "Hold triage; request labs and re-run rules when they result.",
        "irs": [
          {
            "to": "Lin Chen, MD",
            "subj": "Lab request before hematology triage — James Okafor",
            "body": "Dr. Chen,\n\nBefore we can complete triage, please order within the next week:\n• CBC with differential\n• Peripheral smear\n• BCR/ABL1 reflex, qual/quant (LAB105254)\n\nWe will finish triage when results are available.\n\n[Triager name], RN"
          }
        ]
      },
      "docs": [
        {
          "id": "d1",
          "type": "Referral order",
          "title": "Ambulatory referral to Hematology",
          "date": "11/30/2026",
          "author": "L. Chen, MD",
          "pre": "Pre-procedure labs.",
          "hl": "Basophils 0.4, WBC 12.8.",
          "post": "Please evaluate."
        }
      ]
    },
    {
      "id": "haddad",
      "last": "Haddad",
      "first": "Sami",
      "mrn": "1938845",
      "age": 44,
      "sex": "M",
      "src": "External",
      "facility": "Desert Ridge Primary Care (outside)",
      "refMd": "Omar Saleh, MD",
      "spec": "Internal Medicine",
      "algo": "leuko",
      "ind": "Leukocytosis",
      "q": "WBC 11.9, mild. Establish hematology care.",
      "dx": "D72.829 Elevated WBC count",
      "order": "External referral (faxed)",
      "type": "Face-to-face",
      "recv": "2026-11-30",
      "urg": "",
      "status": "RN Received",
      "lastNote": "11/18: WBC 11.9 on routine labs; asymptomatic.",
      "labs": [
        "WBC 11.9 ×10⁹/L (11/18)"
      ],
      "ai": {
        "d": "decline",
        "label": "Decline — capacity (external)",
        "short": "Decline",
        "rec": "Declined- External Referral",
        "summary": "External referral for mild leukocytosis with no malignant diagnosis. Leukocytosis has been closed to external requests since 10/20/2025, so the rule is decline due to capacity.",
        "rule": "External · leukocytosis · benign → decline due to capacity",
        "providers": [
          "—"
        ],
        "excl": "—",
        "prereq": [],
        "plan": "Decline due to capacity; notify the referring provider with alternatives.",
        "irs": [],
        "decline": {
          "reason": "Our division triages benign hematology referrals due to significant capacity constraints, and we are not accepting external requests for leukocytosis at this time.",
          "instead": "A local hematology practice for routine evaluation. If a malignant diagnosis is suspected, please re-refer with supporting results and we will route to malignant hematology."
        }
      },
      "docs": [
        {
          "id": "d1",
          "type": "Referral order",
          "title": "External referral to Hematology",
          "date": "11/30/2026",
          "author": "O. Saleh, MD",
          "pre": "Routine labs.",
          "hl": "WBC 11.9, mild. Establish hematology care.",
          "post": "Asymptomatic."
        }
      ]
    },
    {
      "id": "castillo",
      "last": "Castillo",
      "first": "Rosa",
      "mrn": "8830152",
      "age": 52,
      "sex": "F",
      "src": "Internal",
      "facility": "Pulmonary Medicine, Scottsdale",
      "refMd": "Dana Kim, NP",
      "spec": "Pulmonary Medicine",
      "algo": "clot",
      "ind": "Thrombosis (PE)",
      "q": "Unprovoked PE 11/10 on apixaban. Length of therapy and thrombophilia work-up?",
      "dx": "I26.99 Pulmonary embolism",
      "order": "Ambulatory referral to Hematology",
      "type": "Face-to-face",
      "recv": "2026-12-02",
      "urg": "",
      "status": "RN Received",
      "lastNote": "11/24: PE follow-up, on apixaban 5 mg BID, no bleeding. Unprovoked — no surgery, travel or hormones.",
      "labs": [
        "CBC 11/24 within range",
        "Creatinine 0.8 mg/dL (11/24)"
      ],
      "ai": {
        "d": "f2f",
        "label": "Accept F2F, non-urgent (1–2 months from PE)",
        "short": "F2F · 1–2 mo",
        "rec": "Sent to Scheduling",
        "summary": "Unprovoked PE on 11/10, anticoagulated with apixaban. The question is length of therapy and cause, which the tree accepts face-to-face with a classic provider, non-urgent, 1–2 months from the event. Kusne is excluded for clotting.",
        "rule": "Internal · PE/DVT, length of therapy or cause → F2F with classic, 1–2 months from event",
        "providers": [
          "Favorites: Padrnos, Shah",
          "Also: Harris, Northfelt"
        ],
        "excl": "No Kusne",
        "prereq": [
          {
            "item": "Imaging confirming event",
            "code": "—",
            "st": "Met",
            "src": "CT PE protocol 11/10"
          }
        ],
        "plan": "Accept F2F, non-urgent; schedule 1–2 months from the 11/10 event (12/10/2026 – 01/10/2027).",
        "irs": [],
        "sched": {
          "visit": "New patient, face-to-face. Non-urgent.",
          "prov": "Padrnos or Shah preferred; Harris, Northfelt. No Kusne.",
          "timing": "1–2 months from event: 12/10/2026 – 01/10/2027",
          "labs": "None required before visit"
        }
      },
      "docs": [
        {
          "id": "d1",
          "type": "Referral order",
          "title": "Ambulatory referral to Hematology",
          "date": "12/02/2026",
          "author": "D. Kim, NP",
          "pre": "On apixaban 5 mg BID.",
          "hl": "Unprovoked PE 11/10. Length of therapy and thrombophilia work-up?",
          "post": ""
        },
        {
          "id": "d2",
          "type": "Imaging",
          "title": "CT chest, PE protocol",
          "date": "11/10/2026",
          "author": "Radiology",
          "pre": "Technique: CTA chest.",
          "hl": "Impression: acute segmental pulmonary emboli in the right lower lobe.",
          "post": "No right heart strain."
        }
      ]
    },
    {
      "id": "whitfield",
      "last": "Whitfield",
      "first": "Darlene",
      "mrn": "5103388",
      "age": 67,
      "sex": "F",
      "src": "Internal",
      "facility": "Internal Medicine, Phoenix",
      "refMd": "Michael Osei, MD",
      "spec": "Internal Medicine",
      "algo": "clot",
      "ind": "Anticoagulation management",
      "q": "Please take over apixaban management and refills.",
      "dx": "Z79.01 Long-term anticoagulant use",
      "order": "Ambulatory referral to Hematology",
      "type": "Face-to-face",
      "recv": "2026-12-01",
      "urg": "",
      "status": "Declined- RN Triager",
      "statusBy": "M. Ruiz, RN",
      "statusAt": "12/01 9:40 AM",
      "lastNote": "11/26: DVT 2024, on apixaban long term; requests hematology manage refills.",
      "labs": [
        "CBC 11/26 within range"
      ],
      "ai": {
        "d": "decline",
        "label": "Decline — refills to PCP",
        "short": "Decline",
        "rec": "Declined- RN Triager",
        "summary": "The request is ongoing apixaban management and refills. The team does not have capacity to manage anticoagulation; the rule is decline and recommend the PCP manage refills.",
        "rule": "Internal · anticoagulation management and refills → decline, recommend PCP",
        "providers": [
          "—"
        ],
        "excl": "—",
        "prereq": [],
        "plan": "Decline; recommend PCP manage anticoagulation refills.",
        "irs": [],
        "decline": {
          "reason": "Our team does not have capacity to manage anticoagulation medications.",
          "instead": "Primary care for apixaban management and refills. If a question about length of therapy or cause comes up, please send a new referral."
        }
      },
      "docs": [
        {
          "id": "d1",
          "type": "Referral order",
          "title": "Ambulatory referral to Hematology",
          "date": "12/01/2026",
          "author": "M. Osei, MD",
          "pre": "DVT 2024, on apixaban.",
          "hl": "Please take over apixaban management and refills.",
          "post": ""
        }
      ]
    },
    {
      "id": "torres",
      "last": "Torres",
      "first": "Miguel",
      "mrn": "5518237",
      "age": 39,
      "sex": "M",
      "src": "Internal",
      "facility": "Rheumatology, Scottsdale",
      "refMd": "Peter Wu, MD",
      "spec": "Rheumatology",
      "algo": "clot",
      "ind": "APS (one positive test)",
      "q": "Lupus anticoagulant positive 10/02. Evaluate for APS.",
      "dx": "R76.0 Raised antibody titer",
      "order": "Ambulatory referral to Hematology",
      "type": "Face-to-face",
      "recv": "2026-11-30",
      "urg": "",
      "status": "RN Received",
      "lastNote": "10/20: positive lupus anticoagulant found during work-up of livedo; no thrombosis.",
      "labs": [
        "Lupus anticoagulant: positive (10/02/2026)",
        "CBC 11/20 within range"
      ],
      "ai": {
        "d": "f2f",
        "label": "Accept F2F — after repeat APS labs",
        "short": "F2F · timed",
        "rec": "Sent to Scheduling",
        "summary": "Single positive lupus anticoagulant on 10/02. Undiagnosed APS is accepted face-to-face, but repeat labs are needed 12 weeks after the first test (on or after 12/25/2026), with the consult about 2 weeks later. Dr. Shah preferred; no Kusne.",
        "rule": "Internal · undiagnosed APS, one positive → accept F2F; repeat labs at 12 weeks; consult ~2 weeks later",
        "providers": [
          "1st: Shah",
          "2nd: Padrnos"
        ],
        "excl": "No Kusne",
        "prereq": [
          {
            "item": "CBC with differential",
            "code": "—",
            "st": "Met",
            "src": "CBC 11/20"
          },
          {
            "item": "Beta-2 glycoprotein 1 IgG & IgM",
            "code": "—",
            "st": "Missing",
            "src": "Labs"
          },
          {
            "item": "Lupus anticoagulant panel (repeat)",
            "code": "—",
            "st": "Missing",
            "src": "Due on/after 12/25/2026"
          },
          {
            "item": "Phospholipid IgG & IgM",
            "code": "—",
            "st": "Missing",
            "src": "Labs"
          }
        ],
        "plan": "Accept F2F. Repeat APS labs on or after 12/25/2026; schedule the consult about 2 weeks after labs (~01/08/2027).",
        "irs": [
          {
            "to": "Peter Wu, MD",
            "subj": "APS labs needed — Miguel Torres",
            "body": "Dr. Wu,\n\nHematology has accepted this referral. To confirm or exclude APS, please order the following on or after 12/25/2026 (12 weeks after the first positive test):\n• CBC with differential\n• Beta-2 glycoprotein 1 IgG and IgM\n• Lupus anticoagulant panel\n• Phospholipid IgG and IgM\n\nThe consult will be scheduled about 2 weeks after these result.\n\n[Triager name], RN"
          }
        ],
        "sched": {
          "visit": "New patient, face-to-face.",
          "prov": "Shah preferred; Padrnos. No Kusne.",
          "timing": "About 2 weeks after repeat labs (labs on/after 12/25/2026; visit ~01/08/2027)",
          "labs": "APS panel on or after 12/25/2026"
        }
      },
      "docs": [
        {
          "id": "d1",
          "type": "Referral order",
          "title": "Ambulatory referral to Hematology",
          "date": "11/30/2026",
          "author": "P. Wu, MD",
          "pre": "Livedo work-up.",
          "hl": "Lupus anticoagulant positive 10/02. Evaluate for APS.",
          "post": ""
        },
        {
          "id": "d2",
          "type": "Lab result",
          "title": "Lupus anticoagulant panel",
          "date": "10/02/2026",
          "author": "Coagulation lab",
          "pre": "dRVVT screen prolonged.",
          "hl": "Interpretation: lupus anticoagulant DETECTED.",
          "post": "Repeat testing in 12 weeks recommended."
        }
      ]
    },
    {
      "id": "abbott",
      "last": "Abbott",
      "first": "Janine",
      "mrn": "3307461",
      "age": 55,
      "sex": "F",
      "src": "Internal",
      "facility": "Internal Medicine, Scottsdale",
      "refMd": "Nina Park, MD",
      "spec": "Internal Medicine",
      "algo": "thrombo",
      "ind": "ITP follow-up",
      "q": "Known ITP, platelets stable at 96. Due for follow-up.",
      "dx": "D69.3 Immune thrombocytopenic purpura",
      "order": "Ambulatory referral to Hematology",
      "type": "Face-to-face",
      "recv": "2026-12-02",
      "urg": "",
      "est": true,
      "status": "Sent to Scheduling",
      "statusBy": "M. Ruiz, RN",
      "statusAt": "12/02 8:05 AM",
      "lastNote": "11/30: ITP stable, PLT 96, no bleeding.",
      "labs": [
        "Platelets 96 ×10⁹/L (11/30)"
      ],
      "ai": {
        "d": "f2f",
        "label": "Established — skip triage",
        "short": "Established",
        "rec": "Sent to Scheduling",
        "summary": "Seen in hematology within 3 years (last visit 10/2026). Established patients skip triage and go straight to scheduling.",
        "rule": "Established patient (seen within 3 years) → Sent to Scheduling",
        "providers": [
          "Established hematologist: Dr. Harris"
        ],
        "excl": "—",
        "prereq": [],
        "plan": "Send to scheduling with the established hematologist.",
        "irs": [],
        "sched": {
          "visit": "Return visit",
          "prov": "Dr. Harris (established)",
          "timing": "Per follow-up interval",
          "labs": "Per established plan"
        }
      },
      "docs": [
        {
          "id": "d1",
          "type": "Referral order",
          "title": "Ambulatory referral to Hematology",
          "date": "12/02/2026",
          "author": "N. Park, MD",
          "pre": "Known ITP.",
          "hl": "Platelets stable at 96. Due for follow-up.",
          "post": ""
        }
      ]
    }
  ];
  /* Structured lab results per patient (mock; values match each referral's lab lines).
   * Numeric rows: name, unit, reference range lo–hi, values by date (MM/DD, 2026).
   * rule: the decision-tree threshold for that lab, drawn on the trend.
   * Text rows: a qualitative result on one date; flag marks it abnormal. */
  var PLT = { name: 'Platelets', unit: '×10⁹/L', lo: 150, hi: 450 };
  function lab(base, vals, extra) { return Object.assign({}, base, { vals: vals }, extra || {}); }
  var LABS = {
    ramirez: [
      lab(PLT, { '06/02': 142, '09/14': 88, '11/04': 41, '11/25': 38 }, { rule: { v: 50, label: 'PLT < 50' } }),
      { name: 'Hemoglobin', unit: 'g/dL', lo: 12, hi: 15.5, vals: { '11/25': 12.8 } },
      { name: 'Neutrophils, abs', unit: '×10⁹/L', lo: 1.5, hi: 7, vals: { '11/25': 3.1 } },
      { name: 'Peripheral smear', date: '11/18', text: 'No platelet clumping' }
    ],
    ahmed: [
      lab(PLT, { '11/30': 24 }, { rule: { v: 30, label: 'ITP urgent if PLT < 30' } }),
      { name: 'Hemoglobin', unit: 'g/dL', lo: 12, hi: 15.5, vals: { '11/30': 13.4 } },
      { name: 'WBC', unit: '×10⁹/L', lo: 3.4, hi: 9.6, vals: { '11/30': 6.2 } },
      { name: 'Peripheral smear', date: '11/30', text: 'No clumping, large platelets' }
    ],
    larsen: [lab(PLT, { '05/12': 101, '11/20': 92 }, { rule: { v: 50, label: 'PLT < 50' } })],
    nguyen: [
      { name: 'WBC', unit: '×10⁹/L', lo: 3.4, hi: 9.6, vals: { '11/28': 11.4 } },
      { name: 'Lymphocytes, abs', unit: '×10⁹/L', lo: 1, hi: 3.1, vals: { '11/28': 6.2 } },
      { name: 'Neutrophils, abs', unit: '×10⁹/L', lo: 1.5, hi: 7, vals: { '11/28': 4.3 } },
      { name: 'Hemoglobin', unit: 'g/dL', lo: 13.5, hi: 17.5, vals: { '11/28': 14.1 } },
      lab(PLT, { '11/28': 214 })
    ],
    brennan: [
      { name: 'WBC', unit: '×10⁹/L', lo: 3.4, hi: 9.6, vals: { '11/24': 14.2 } },
      { name: 'Neutrophils, abs', unit: '×10⁹/L', lo: 1.5, hi: 7, vals: { '11/24': 11.0 } }
    ],
    okafor: [
      { name: 'WBC', unit: '×10⁹/L', lo: 3.4, hi: 9.6, vals: { '11/22': 12.8 } },
      { name: 'Basophils, abs', unit: '×10⁹/L', lo: 0, hi: 0.2, vals: { '11/22': 0.4 } }
    ],
    haddad: [{ name: 'WBC', unit: '×10⁹/L', lo: 3.4, hi: 9.6, vals: { '11/18': 11.9 } }],
    castillo: [
      { name: 'CBC', date: '11/24', text: 'Within range' },
      { name: 'Creatinine', unit: 'mg/dL', lo: 0.59, hi: 1.04, vals: { '11/24': 0.8 } }
    ],
    whitfield: [{ name: 'CBC', date: '11/26', text: 'Within range' }],
    torres: [
      { name: 'Lupus anticoagulant', date: '10/02', text: 'Positive', flag: true },
      { name: 'CBC', date: '11/20', text: 'Within range' }
    ],
    abbott: [lab(PLT, { '11/30': 96 })]
  };
  return { TODAY: TODAY, TODAY_ISO: TODAY_ISO, STAGES: STAGES, STATUSES: STATUSES, DECISIONS: DECISIONS, ALGOS: ALGOS, COLS: COLS, PATIENTS: PATIENTS, LABS: LABS };
})();
