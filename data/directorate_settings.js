// Directorate settings for the Pharmacy Workload Planner.
// Edit it on the "Directorate settings" page of Workload Planner.html. If editing by hand,
// keep the JSON format: double quotes, and a comma after every entry but the last.
window.DIRECTORATE_SETTINGS = {
  "directorates": [
    {"directorate":"*","hxBands":[18,24,48],"priHrs":24,"notRvDays":7,"unrevHrs":48,"unrevDays":7},
    {"directorate":"Surgery","staff":{"perRow":2,"cells":[{"key":"coord","label":"Co-ordinator"},{"key":"mrPharm","label":"Meds Rec Pharmacist"},{"key":"latePharm","label":"Late pharmacists"},{"key":"mrTech","label":"Meds Rec IMM Tech"},{"key":"lateCover","label":"Late ward cover"},{"key":"mrTrainee","label":"Meds Rec Trainee"},{"blank":true},{"key":"pmLong","label":"PM long stay reviews","note":"[from SSEH lunch cover]"}]}}
  ]
};
