/** Outbound links to primary sources. Safe to import from client components. */
export const chemblUrl = (id: string) => `https://www.ebi.ac.uk/chembl/explore/compound/${id}`;
export const ctgovStudyUrl = (nctId: string) => `https://clinicaltrials.gov/study/${nctId}`;
export const pubmedUrl = (pmid: string) => `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`;
export const openTargetsDrugUrl = (chemblId: string) => `https://platform.opentargets.org/drug/${chemblId}`;
export const openTargetsTargetUrl = (ensemblId: string) => `https://platform.opentargets.org/target/${ensemblId}`;
