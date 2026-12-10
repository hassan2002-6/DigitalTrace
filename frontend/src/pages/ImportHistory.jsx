import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    AlertCircle,
    ArrowLeft,
    ArrowRight,
    CheckCircle,
    Download,
    ExternalLink,
    ShieldCheck,
    UploadCloud
} from 'lucide-react';
import api from '../services/api';

const STEPS = [
    'Choose browser',
    'Get export tool',
    'Install',
    'Export',
    'Upload',
    'Complete'
];

const STORE_LINKS = {
    chrome: 'https://chromewebstore.google.com/search/browser%20history%20export%20CSV',
    edge: 'https://microsoftedge.microsoft.com/addons/search/browser%20history%20export%20CSV'
};

function ImportHistory() {
    const [browser, setBrowser] = useState(() => sessionStorage.getItem('importBrowser') || '');
    const [step, setStep] = useState(() => {
        const savedStep = Number(sessionStorage.getItem('importStep') || 0);
        return savedStep >= 0 && savedStep < 5 ? savedStep : 0;
    });
    const [selectedFile, setSelectedFile] = useState(null);
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState('');
    const [errorDetails, setErrorDetails] = useState([]);
    const [result, setResult] = useState(null);
    const fileInputRef = useRef(null);

    useEffect(() => {
        sessionStorage.setItem('importBrowser', browser);
    }, [browser]);

    useEffect(() => {
        sessionStorage.setItem('importStep', String(step));
    }, [step]);

    const selectBrowser = (value) => {
        setBrowser(value);
        setError('');
    };

    const validateFile = (file) => {
        setError('');
        setErrorDetails([]);

        if (!file) {
            setSelectedFile(null);
            return;
        }

        if (!file.name.toLowerCase().endsWith('.csv')) {
            setSelectedFile(null);
            setError('Please select a CSV file.');
            return;
        }

        if (file.size > 4 * 1024 * 1024) {
            setSelectedFile(null);
            setError('File size must not exceed 4 MB.');
            return;
        }

        setSelectedFile(file);
    };

    const handleDrop = (event) => {
        event.preventDefault();
        validateFile(event.dataTransfer.files?.[0]);
    };

    const uploadFile = async (event) => {
        event.preventDefault();

        if (!selectedFile || uploading) {
            return;
        }

        setUploading(true);
        setError('');
        setErrorDetails([]);

        try {
            const formData = new FormData();
            formData.append('file', selectedFile);
            const response = await api.post('/history/upload', formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });

            setResult(response.data);
            setStep(5);
            setSelectedFile(null);
        } catch (uploadError) {
            if (uploadError.response?.status === 401) {
                setError('Your session has expired. Sign in again and return to this page.');
            } else {
                setError(uploadError.response?.data?.message || 'Unable to upload the file. Check your connection and try again.');
            }
            setErrorDetails(
                Array.isArray(uploadError.response?.data?.errors)
                    ? uploadError.response.data.errors
                    : []
            );
        } finally {
            setUploading(false);
        }
    };

    const next = () => {
        if (step === 0 && !browser) {
            setError('Choose Chrome or Edge to continue.');
            return;
        }
        setError('');
        setStep((current) => Math.min(current + 1, 5));
    };

    const back = () => {
        setError('');
        setStep((current) => Math.max(current - 1, 0));
    };

    const browserName = browser === 'edge' ? 'Microsoft Edge' : 'Google Chrome';
    const storeName = browser === 'edge' ? 'Microsoft Edge Add-ons' : 'Chrome Web Store';

    return (
        <div className="dashboard-page import-guide">
            <div className="page-header">
                <div>
                    <h1>Import Your Browser History</h1>
                    <p>Get a CSV, validate it, and upload it to DigitalTrace.</p>
                </div>
            </div>

            <div className="import-progress" aria-label="Import progress">
                {STEPS.map((label, index) => (
                    <div
                        key={label}
                        className={[
                            'import-step',
                            index === step ? 'active' : '',
                            index < step ? 'complete' : ''
                        ].filter(Boolean).join(' ')}
                    >
                        <span>{index < step ? <CheckCircle size={16} /> : index + 1}</span>
                        <small>{label}</small>
                    </div>
                ))}
            </div>

            <section className="dashboard-panel import-panel">
                {step === 0 && (
                    <div className="import-browser-step">
                        <div className="import-section-heading">
                            <span className="import-eyebrow">Step 1</span>
                            <h2>Which browser do you use?</h2>
                            <p>Select the browser that contains the history you want to analyze.</p>
                        </div>

                        <div className="browser-options" role="radiogroup" aria-label="Browser">
                            <button
                                type="button"
                                role="radio"
                                aria-checked={browser === 'chrome'}
                                className={`browser-option chrome ${browser === 'chrome' ? 'selected' : ''}`}
                                onClick={() => selectBrowser('chrome')}
                            >
                                <span className="browser-mark chrome-mark">C</span>
                                <strong>Google Chrome</strong>
                                <small>Chromium browser</small>
                            </button>
                            <button
                                type="button"
                                role="radio"
                                aria-checked={browser === 'edge'}
                                className={`browser-option edge ${browser === 'edge' ? 'selected' : ''}`}
                                onClick={() => selectBrowser('edge')}
                            >
                                <span className="browser-mark edge-mark">E</span>
                                <strong>Microsoft Edge</strong>
                                <small>Chromium browser</small>
                            </button>
                        </div>

                        {error && <p className="import-inline-error"><AlertCircle size={16} /> {error}</p>}
                    </div>
                )}

                {step === 1 && (
                    <div>
                        <span className="import-eyebrow">Step 2</span>
                        <h2>Find a history export tool</h2>
                        <p className="import-lead">
                            No extension is recommended here because listings and features have not been independently verified.
                            Search the official {storeName} and check the listing and permissions before choosing a tool:
                        </p>
                        <ul className="import-check-list">
                            <li><CheckCircle size={17} /> confirms it can export browser history</li>
                            <li><CheckCircle size={17} /> confirms CSV export is available</li>
                            <li><CheckCircle size={17} /> confirms the CSV includes URLs and visit timestamps</li>
                            <li><CheckCircle size={17} /> review requested permissions and install only if comfortable with them</li>
                        </ul>
                        <a
                            className="store-link"
                            href={STORE_LINKS[browser]}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            <ExternalLink size={18} />
                            Search official {storeName}
                        </a>
                        <div className="privacy-callout">
                            <ShieldCheck size={20} />
                            <div>
                                <strong>Review before installing</strong>
                                <p>Browsing history can contain sensitive personal activity. Install only from the official store and review the publisher, reviews, and permissions.</p>
                            </div>
                        </div>
                    </div>
                )}

                {step === 2 && (
                    <div>
                        <span className="import-eyebrow">Step 3</span>
                        <h2>Install and configure safely</h2>
                        <ol className="import-instructions">
                            <li><strong>Open the official store.</strong><span>Use the store link from the previous step and verify the listing belongs to the expected publisher.</span></li>
                            <li><strong>Install the extension.</strong><span>Use the installation control shown on the official store listing. DigitalTrace cannot install it for you.</span></li>
                            <li><strong>Pin or open the extension.</strong><span>Pin it from the toolbar puzzle/menu icon if you want it easier to find.</span></li>
                            <li><strong>Review permissions.</strong><span>Grant access only if you trust the extension and agree with the permissions it requests.</span></li>
                            <li><strong>Check export options.</strong><span>If available, choose CSV and ensure URLs and visit timestamps are included. A date-range option may not be available.</span></li>
                        </ol>
                        <div className="toolbar-illustration" aria-label="Generic browser toolbar illustration">
                            <span className="toolbar-window">Aa</span>
                            <span className="toolbar-puzzle">•••</span>
                            <span className="toolbar-extension">Extension</span>
                        </div>
                    </div>
                )}

                {step === 3 && (
                    <div>
                        <span className="import-eyebrow">Step 4</span>
                        <h2>Export and download the CSV</h2>
                        <ol className="import-instructions">
                            <li><strong>Open the installed extension.</strong><span>Use the browser toolbar icon.</span></li>
                            <li><strong>Check the extension's export instructions.</strong><span>Controls and supported formats vary; do not assume a particular export button or CSV option exists.</span></li>
                            <li><strong>Choose the date range if offered.</strong><span>If date filtering is unavailable, the export may include a different time span than intended.</span></li>
                            <li><strong>Export as CSV if supported.</strong><span>DigitalTrace accepts CSV, not JSON, HTML, XLS, or screenshots. If CSV is unavailable, choose another verified tool.</span></li>
                            <li><strong>Download and locate the file.</strong><span>Check Downloads, then confirm its headers include URL and Visit Time or a recognized equivalent.</span></li>
                        </ol>
                        <div className="troubleshooting">
                            <strong>Common issues</strong>
                            <p><b>Extension hidden:</b> pin it from the toolbar menu.</p>
                            <p><b>Missing permission:</b> review the extension's documentation and browser permissions; grant access only if you trust the extension.</p>
                            <p><b>Empty export:</b> confirm history exists in this browser profile and widen the date range if the extension supports it.</p>
                            <p><b>Wrong format:</b> export CSV again and open the file in a text editor to verify headers.</p>
                        </div>
                    </div>
                )}

                {step === 4 && (
                    <form onSubmit={uploadFile}>
                        <span className="import-eyebrow">Step 5</span>
                        <h2>Upload to DigitalTrace</h2>
                        <p className="import-lead">CSV only · maximum 4 MB · maximum 50,000 rows</p>

                        <div
                            className="import-dropzone"
                            onDragOver={(event) => event.preventDefault()}
                            onDrop={handleDrop}
                            onClick={() => fileInputRef.current?.click()}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                    fileInputRef.current?.click();
                                }
                            }}
                        >
                            <UploadCloud size={38} />
                            <strong>Choose or drop a CSV file</strong>
                            <span>{selectedFile ? selectedFile.name : 'Existing upload functionality is used securely'}</span>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept=".csv,text/csv"
                                hidden
                                onChange={(event) => validateFile(event.target.files?.[0])}
                            />
                        </div>

                        <div className="csv-format-note">
                            <strong>Required headers</strong>
                            <p><code>URL</code> and either <code>Visit Time</code> or both <code>Date</code> and <code>Time</code>. <code>Title</code> and <code>Visit Count</code> are optional.</p>
                        </div>

                        <div className="privacy-callout">
                            <ShieldCheck size={20} />
                            <div>
                                <strong>Team visibility</strong>
                                <p>Browsing history uploaded to DigitalTrace is visible to registered team members. Upload only history you are comfortable sharing.</p>
                            </div>
                        </div>

                        {error && (
                            <div className="error-message">
                                <AlertCircle size={18} />
                                <span>{error}</span>
                            </div>
                        )}
                        {errorDetails.length > 0 && (
                            <ul className="upload-errors">
                                {errorDetails.map((detail, index) => <li key={index}>{detail}</li>)}
                            </ul>
                        )}

                        <button type="submit" className="primary-button import-upload-button" disabled={!selectedFile || uploading}>
                            {uploading ? 'Uploading...' : 'Upload and Analyze'}
                        </button>
                        <Link className="sample-link" to="/upload">
                            <Download size={16} /> Open the existing upload page or download a sample
                        </Link>
                    </form>
                )}

                {step === 5 && result && (
                    <div className="import-success">
                        <div className="success-icon"><CheckCircle size={42} /></div>
                        <span className="import-eyebrow">Import complete</span>
                        <h2>Browser history imported</h2>
                        <p>{result.message}</p>
                        <div className="success-stats">
                            <div><strong>{result.total_records}</strong><span>Total rows</span></div>
                            <div><strong>{result.imported_records}</strong><span>Imported</span></div>
                            <div><strong>{result.duplicates}</strong><span>Duplicates skipped</span></div>
                        </div>
                        <div className="success-actions">
                            <Link className="primary-button" to="/">Dashboard</Link>
                            <Link className="secondary-button" to="/analytics">Analytics</Link>
                            <Link className="secondary-button" to="/history">Browsing History</Link>
                        </div>
                    </div>
                )}

                {step < 5 && (
                    <div className="import-navigation">
                        <button type="button" className="secondary-button" onClick={back} disabled={step === 0}>
                            <ArrowLeft size={17} /> Back
                        </button>
                        {step < 4 && (
                            <button type="button" className="primary-button" onClick={next}>
                                Next <ArrowRight size={17} />
                            </button>
                        )}
                    </div>
                )}
            </section>
        </div>
    );
}

export default ImportHistory;
