"""Starter lists (client onboarding Phase 5b): common lab tests, radiology studies and medicines a new hospital can load and
then edit, instead of typing from zero. Never with prices: prices are always the hospital's own (lab and radiology prices
go through Billing's approval; a medicine's MRP comes from the hospital's own stock and suppliers)."""

# code, name, category, sample type, container, turnaround hours
LAB_TESTS = [
    ('CBC', 'Complete Blood Count (CBC)', 'Hematology', 'Whole Blood (EDTA)', 'Lavender Top Tube', 4),
    ('ESR', 'Erythrocyte Sedimentation Rate (ESR)', 'Hematology', 'Whole Blood (EDTA)', 'Lavender Top Tube', 4),
    ('PSMEAR', 'Peripheral Smear', 'Hematology', 'Whole Blood (EDTA)', 'Lavender Top Tube', 24),
    ('BGRH', 'Blood Group and Rh Typing', 'Hematology', 'Whole Blood (EDTA)', 'Lavender Top Tube', 2),
    ('PTINR', 'Prothrombin Time / INR', 'Coagulation', 'Citrated Plasma', 'Blue Top Tube', 4),
    ('APTT', 'Activated Partial Thromboplastin Time (aPTT)', 'Coagulation', 'Citrated Plasma', 'Blue Top Tube', 4),
    ('FBS', 'Fasting Blood Sugar', 'Biochemistry', 'Fluoride Plasma', 'Grey Top Tube', 2),
    ('PPBS', 'Post-prandial Blood Sugar', 'Biochemistry', 'Fluoride Plasma', 'Grey Top Tube', 2),
    ('RBS', 'Random Blood Sugar', 'Biochemistry', 'Fluoride Plasma', 'Grey Top Tube', 1),
    ('HBA1C', 'Glycated Haemoglobin (HbA1c)', 'Biochemistry', 'Whole Blood (EDTA)', 'Lavender Top Tube', 24),
    ('LFT', 'Liver Function Test (LFT)', 'Biochemistry', 'Serum (SST)', 'Gold Top Tube', 6),
    ('KFT', 'Kidney Function Test (KFT)', 'Biochemistry', 'Serum (SST)', 'Gold Top Tube', 6),
    ('LIPID', 'Lipid Profile', 'Biochemistry', 'Serum (SST)', 'Gold Top Tube', 6),
    ('ELEC', 'Serum Electrolytes (Na, K, Cl)', 'Biochemistry', 'Serum (SST)', 'Gold Top Tube', 2),
    ('UREA', 'Blood Urea', 'Biochemistry', 'Serum (SST)', 'Gold Top Tube', 4),
    ('CREAT', 'Serum Creatinine', 'Biochemistry', 'Serum (SST)', 'Gold Top Tube', 4),
    ('URIC', 'Serum Uric Acid', 'Biochemistry', 'Serum (SST)', 'Gold Top Tube', 6),
    ('CALC', 'Serum Calcium', 'Biochemistry', 'Serum (SST)', 'Gold Top Tube', 6),
    ('AMYL', 'Serum Amylase', 'Biochemistry', 'Serum (SST)', 'Gold Top Tube', 6),
    ('CRP', 'C-Reactive Protein (CRP)', 'Immunology', 'Serum (SST)', 'Gold Top Tube', 6),
    ('TROPI', 'Troponin I', 'Cardiac markers', 'Serum (SST)', 'Gold Top Tube', 1),
    ('TFT', 'Thyroid Profile (T3, T4, TSH)', 'Immunoassay', 'Serum (SST)', 'Gold Top Tube', 24),
    ('TSH', 'Thyroid Stimulating Hormone (TSH)', 'Immunoassay', 'Serum (SST)', 'Gold Top Tube', 24),
    ('VITD', 'Vitamin D (25-OH)', 'Immunoassay', 'Serum (SST)', 'Gold Top Tube', 48),
    ('VITB12', 'Vitamin B12', 'Immunoassay', 'Serum (SST)', 'Gold Top Tube', 48),
    ('HIV', 'HIV 1 and 2 Antibodies', 'Serology', 'Serum (SST)', 'Gold Top Tube', 6),
    ('HBSAG', 'Hepatitis B Surface Antigen (HBsAg)', 'Serology', 'Serum (SST)', 'Gold Top Tube', 6),
    ('HCV', 'Hepatitis C Antibody (Anti-HCV)', 'Serology', 'Serum (SST)', 'Gold Top Tube', 6),
    ('WIDAL', 'Widal Test', 'Serology', 'Serum (SST)', 'Red Top Tube', 6),
    ('DENGNS1', 'Dengue NS1 Antigen', 'Serology', 'Serum (SST)', 'Red Top Tube', 6),
    ('MALAG', 'Malaria Antigen (Rapid)', 'Serology', 'Whole Blood (EDTA)', 'Lavender Top Tube', 2),
    ('URINE', 'Urine Routine and Microscopy', 'Clinical pathology', 'Urine', 'Sterile Container', 4),
    ('UCS', 'Urine Culture and Sensitivity', 'Microbiology', 'Urine', 'Sterile Container', 72),
    ('BCS', 'Blood Culture and Sensitivity', 'Microbiology', 'Whole Blood', 'Blood Culture Bottle', 120),
    ('STOOL', 'Stool Routine', 'Clinical pathology', 'Stool', 'Sterile Container', 6),
    ('ABG', 'Arterial Blood Gas (ABG)', 'Biochemistry', 'Arterial Blood', 'Heparin Syringe', 1),
]

# code, name, modality code (CT, MR, US, XR), body part, contrast
STUDIES = [
    ('XR-CHEST-PA', 'X-ray Chest PA view', 'XR', 'Chest', False),
    ('XR-ABD', 'X-ray Abdomen (erect)', 'XR', 'Abdomen', False),
    ('XR-KUB', 'X-ray KUB', 'XR', 'Abdomen', False),
    ('XR-CSPINE', 'X-ray Cervical Spine AP/Lat', 'XR', 'Spine', False),
    ('XR-LSSPINE', 'X-ray Lumbosacral Spine AP/Lat', 'XR', 'Spine', False),
    ('XR-KNEE', 'X-ray Knee AP/Lat', 'XR', 'Knee', False),
    ('XR-PELVIS', 'X-ray Pelvis AP', 'XR', 'Pelvis', False),
    ('XR-PNS', 'X-ray Paranasal Sinuses', 'XR', 'Head', False),
    ('US-ABD', 'Ultrasound Whole Abdomen', 'US', 'Abdomen', False),
    ('US-PELVIS', 'Ultrasound Pelvis', 'US', 'Pelvis', False),
    ('US-KUB', 'Ultrasound KUB', 'US', 'Abdomen', False),
    ('US-NECK', 'Ultrasound Neck / Thyroid', 'US', 'Neck', False),
    ('US-OBS', 'Ultrasound Obstetric (PC-PNDT)', 'US', 'Pelvis', False),
    ('CT-HEAD', 'CT Head (plain)', 'CT', 'Head', False),
    ('CT-CHEST', 'CT Chest (HRCT)', 'CT', 'Chest', False),
    ('CT-ABD-C', 'CT Abdomen and Pelvis (contrast)', 'CT', 'Abdomen', True),
    ('CT-KUB', 'CT KUB (plain)', 'CT', 'Abdomen', False),
    ('MR-BRAIN', 'MRI Brain (plain)', 'MR', 'Head', False),
    ('MR-LSSPINE', 'MRI Lumbosacral Spine', 'MR', 'Spine', False),
    ('MR-KNEE', 'MRI Knee', 'MR', 'Knee', False),
]

# code, generic name, strength, form (category), unit, schedule
MEDICINES = [
    ('PARA500', 'Paracetamol', '500 mg', 'TABLET', 'TABLET', 'OTC'),
    ('PARA650', 'Paracetamol', '650 mg', 'TABLET', 'TABLET', 'OTC'),
    ('PARAINF', 'Paracetamol infusion', '1 g/100 ml', 'IV_FLUID', 'VIAL', 'H'),
    ('IBU400', 'Ibuprofen', '400 mg', 'TABLET', 'TABLET', 'OTC'),
    ('DICLOINJ', 'Diclofenac sodium injection', '75 mg/3 ml', 'INJECTION', 'AMPOULE', 'H'),
    ('AMOX500', 'Amoxicillin', '500 mg', 'CAPSULE', 'CAPSULE', 'H'),
    ('AMOXCLAV625', 'Amoxicillin + Clavulanic acid', '625 mg', 'TABLET', 'TABLET', 'H'),
    ('AZI500', 'Azithromycin', '500 mg', 'TABLET', 'TABLET', 'H1'),
    ('CEFIX200', 'Cefixime', '200 mg', 'TABLET', 'TABLET', 'H1'),
    ('CEFTRI1G', 'Ceftriaxone injection', '1 g', 'INJECTION', 'VIAL', 'H1'),
    ('CIPRO500', 'Ciprofloxacin', '500 mg', 'TABLET', 'TABLET', 'H1'),
    ('METRO400', 'Metronidazole', '400 mg', 'TABLET', 'TABLET', 'H'),
    ('PANTO40', 'Pantoprazole', '40 mg', 'TABLET', 'TABLET', 'H'),
    ('PANTOINJ', 'Pantoprazole injection', '40 mg', 'INJECTION', 'VIAL', 'H'),
    ('ONDAN4', 'Ondansetron', '4 mg', 'TABLET', 'TABLET', 'H'),
    ('ONDANINJ', 'Ondansetron injection', '2 mg/ml', 'INJECTION', 'AMPOULE', 'H'),
    ('DOMP10', 'Domperidone', '10 mg', 'TABLET', 'TABLET', 'H'),
    ('ORS', 'Oral Rehydration Salts', 'WHO formula', 'OTHER', 'STRIP', 'OTC'),
    ('CETIR10', 'Cetirizine', '10 mg', 'TABLET', 'TABLET', 'OTC'),
    ('MONT10', 'Montelukast', '10 mg', 'TABLET', 'TABLET', 'H'),
    ('SALBINH', 'Salbutamol inhaler', '100 mcg/dose', 'INHALER', 'STRIP', 'H'),
    ('METF500', 'Metformin', '500 mg', 'TABLET', 'TABLET', 'H'),
    ('GLIM1', 'Glimepiride', '1 mg', 'TABLET', 'TABLET', 'H'),
    ('INSREG', 'Human insulin (regular)', '40 IU/ml', 'INJECTION', 'VIAL', 'H'),
    ('AMLO5', 'Amlodipine', '5 mg', 'TABLET', 'TABLET', 'H'),
    ('TELMI40', 'Telmisartan', '40 mg', 'TABLET', 'TABLET', 'H'),
    ('ATOR10', 'Atorvastatin', '10 mg', 'TABLET', 'TABLET', 'H'),
    ('ASP75', 'Aspirin', '75 mg', 'TABLET', 'TABLET', 'OTC'),
    ('CLOP75', 'Clopidogrel', '75 mg', 'TABLET', 'TABLET', 'H'),
    ('ENOX40', 'Enoxaparin injection', '40 mg', 'INJECTION', 'VIAL', 'H'),
    ('FURO40', 'Furosemide', '40 mg', 'TABLET', 'TABLET', 'H'),
    ('FUROINJ', 'Furosemide injection', '10 mg/ml', 'INJECTION', 'AMPOULE', 'H'),
    ('NS500', 'Sodium chloride 0.9% (Normal saline)', '500 ml', 'IV_FLUID', 'VIAL', 'H'),
    ('RL500', 'Ringer lactate', '500 ml', 'IV_FLUID', 'VIAL', 'H'),
    ('DNS500', 'Dextrose 5% + Sodium chloride 0.9%', '500 ml', 'IV_FLUID', 'VIAL', 'H'),
    ('D25', 'Dextrose 25% injection', '25 ml', 'INJECTION', 'VIAL', 'H'),
    ('ADR1', 'Adrenaline injection', '1 mg/ml', 'INJECTION', 'AMPOULE', 'H'),
    ('ATRO06', 'Atropine injection', '0.6 mg/ml', 'INJECTION', 'AMPOULE', 'H'),
    ('HYDRO100', 'Hydrocortisone injection', '100 mg', 'INJECTION', 'VIAL', 'H'),
    ('DEXA8', 'Dexamethasone injection', '8 mg/2 ml', 'INJECTION', 'AMPOULE', 'H'),
    ('TRAM50', 'Tramadol injection', '50 mg/ml', 'INJECTION', 'AMPOULE', 'H1'),
    ('MORPH10', 'Morphine injection', '10 mg/ml', 'INJECTION', 'AMPOULE', 'X'),
    ('MIDAZ5', 'Midazolam injection', '5 mg/ml', 'INJECTION', 'VIAL', 'H1'),
    ('POVID', 'Povidone-iodine solution', '5%', 'OTHER', 'STRIP', 'OTC'),
    ('SILVSULF', 'Silver sulfadiazine cream', '1%', 'OINTMENT', 'STRIP', 'H'),
]


def rows(kind):
    """The starter list as import rows (the same shape a CSV gives), so it goes through the same checks and preview."""
    if kind == 'LAB_TESTS':
        return [{'code': c, 'name': n, 'category': cat, 'sample_type': s, 'container_type': ct, 'turnaround_hours': str(h)}
                for c, n, cat, s, ct, h in LAB_TESTS]
    if kind == 'RADIOLOGY_STUDIES':
        return [{'code': c, 'name': n, 'modality': m, 'body_part': b, 'contrast': 'yes' if con else 'no'} for c, n, m, b, con in STUDIES]
    if kind == 'MEDICINES':
        return [{'code': c, 'name': f'{g} {s}', 'generic_name': g, 'strength': s, 'form': f, 'unit': u, 'schedule': sch}
                for c, g, s, f, u, sch in MEDICINES]
    return []
