// import React, { useState, useEffect, useRef } from 'react';
// import {
//     Box, Button, IconButton, Text, Switch, Tooltip, Flex, Accordion, AccordionItem,
//     AccordionButton, AccordionPanel, AccordionIcon, Alert, AlertIcon, useToast
// } from '@chakra-ui/react';
// import { InfoIcon, ChevronDownIcon, ChevronUpIcon } from '@chakra-ui/icons';
// import modulesConfig from '../modules/config'; // Correct reference to modules
// import ConfigModal from './ConfigModal';

// const ModulesMenu = ({ animationManager }) => {
//     const [selectedModule, setSelectedModule] = useState(null);
//     const [moduleSettings, setModuleSettings] = useState({});
//     const [isModalOpen, setIsModalOpen] = useState(false);
//     const [isMenuOpen, setIsMenuOpen] = useState(false);
//     const [error, setError] = useState(''); // State to handle errors
//     const containerRef = useRef(null);
//     const toast = useToast(); // Initialize the toast function

//     // Load settings from localStorage or use default from config
//     useEffect(() => {
//         const initialSettings = {};
//         modulesConfig.modules.forEach(module => {
//             const storedSettings = localStorage.getItem(module.name);
//             initialSettings[module.name] = storedSettings ? JSON.parse(storedSettings) : { ...module.settings };
//         });
//         setModuleSettings(initialSettings);
//     }, []);

//     // Save settings to localStorage
//     const saveSettingsToLocalStorage = () => {
//         Object.keys(moduleSettings).forEach(moduleName => {
//             localStorage.setItem(moduleName, JSON.stringify(moduleSettings[moduleName]));
//         });
//     };

//     const handleSwitchChange = (module, isChecked) => {
//         // Save updated settings to localStorage
//         saveSettingsToLocalStorage();
//         import(`../modules/${module.path}`).then(moduleInstance => {
//             if (isChecked) {
//                 if (!containerRef.current) {
//                     console.error('Module container reference is invalid. Unable to start the module.');
//                     setError('Module container reference is invalid. Unable to start the module.');
//                     return;
//                 }
//                 setError(''); // Clear any previous error

//                 // Start the module and pass the toast function as a prop
//                 moduleInstance.start(animationManager, moduleSettings[module.name], containerRef, toast);
//             } else {
//                 moduleInstance.stop(animationManager);
//             }
//         }).catch(err => {
//             console.error(`Failed to load the module: ${module.name}`, err);
//             setError(`Failed to load the module: ${module.name}`);
//         });
//     };

//     const handleConfigClick = (module) => {
//         if (moduleSettings[module.name]) {
//             setSelectedModule(module);
//             setIsModalOpen(true);
//         } else {
//             console.error("Settings not found for the selected module.");
//             setError("Settings not found for the selected module.");
//         }
//     };

//     const handleModalClose = () => {
//         setIsModalOpen(false);
//         setSelectedModule(null);
//     };

//     const handleInputChange = (e) => {
//         const { name, value } = e.target;
//         setModuleSettings(prevSettings => ({
//             ...prevSettings,
//             [selectedModule.name]: {
//                 ...prevSettings[selectedModule.name],
//                 [name]: value,
//             },
//         }));
//     };

//     const handleNumberInputChange = (name, value) => {
//         setModuleSettings(prevSettings => ({
//             ...prevSettings,
//             [selectedModule.name]: {
//                 ...prevSettings[selectedModule.name],
//                 [name]: value,
//             },
//         }));
//     };

//     const handleSaveConfig = () => {
//         saveSettingsToLocalStorage();
//         setIsModalOpen(false);
//     };

//     const toggleMenu = () => {
//         setIsMenuOpen(!isMenuOpen);
//     };

//     return (
//         <Box position="fixed" right="1rem" top="1rem" bg="white" p={4} borderRadius="md" boxShadow="lg">
//             <Flex justify="space-between" align="center">
//                 <Text fontSize="xl" mb={4}>Modules</Text>
//                 <IconButton
//                     icon={isMenuOpen ? <ChevronUpIcon /> : <ChevronDownIcon />}
//                     onClick={toggleMenu}
//                     variant="outline"
//                     size="sm"
//                 />
//             </Flex>

//             {/* Display error message */}
//             {error && (
//                 <Alert status="error" mb={4}>
//                     <AlertIcon />
//                     {error}
//                 </Alert>
//             )}

//             {isMenuOpen && (
//                 <Accordion allowMultiple>
//                     {modulesConfig.modules.map((module, index) => (
//                         <AccordionItem key={index}>
//                             <AccordionButton>
//                                 <Box flex="1" textAlign="left">{module.name}</Box>
//                                 <AccordionIcon />
//                             </AccordionButton>
//                             <AccordionPanel pb={4}>
//                                 <Flex align="center" justify="space-between" mb={2}>
//                                     <Tooltip label={module.description} placement="top">
//                                         <InfoIcon />
//                                     </Tooltip>
//                                     <Switch onChange={(e) => handleSwitchChange(module, e.target.checked)} />
//                                     <Button size="sm" onClick={() => handleConfigClick(module)}>Config</Button>
//                                 </Flex>
//                             </AccordionPanel>
//                         </AccordionItem>
//                     ))}
//                 </Accordion>
//             )}

//             <Box ref={containerRef} id="module-container" /> {/* Container for the modules */}
            
//             {selectedModule && (
//                 <ConfigModal
//                     isOpen={isModalOpen}
//                     onClose={handleModalClose}
//                     onSave={handleSaveConfig} // Save on button click
//                     module={selectedModule}
//                     settings={moduleSettings[selectedModule.name]}
//                     handleInputChange={handleInputChange}
//                     handleNumberInputChange={handleNumberInputChange}
//                 />
//             )}
//         </Box>
//     );
// };

// export default ModulesMenu;

import React, { useState, useEffect, useRef } from 'react';
import {
    Box, Button, IconButton, Text, Switch, Tooltip, Flex, Accordion, AccordionItem,
    AccordionButton, AccordionPanel, AccordionIcon, Alert, AlertIcon, useToast
} from '@chakra-ui/react';
import { InfoIcon, ChevronDownIcon, ChevronUpIcon } from '@chakra-ui/icons';
import modulesConfig from '../modules/config'; // Correct reference to modules
import ConfigModal from './ConfigModal';

const ModulesMenu = ({ animationManager }) => {
    const [selectedModule, setSelectedModule] = useState(null);
    const [moduleSettings, setModuleSettings] = useState({});
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [error, setError] = useState(''); // State to handle errors
    const [autoStartCompleted, setAutoStartCompleted] = useState(false); // Track auto-start
    const containerRef = useRef(null);
    const toast = useToast(); // Initialize the toast function

    // Load settings from localStorage or use default from config
    useEffect(() => {
        const initialSettings = {};
        modulesConfig.modules.forEach(module => {
            const storedSettings = localStorage.getItem(module.name);
            initialSettings[module.name] = storedSettings ? JSON.parse(storedSettings) : { ...module.settings };
        });
        setModuleSettings(initialSettings);
    }, []);

    // Auto-start PSS LLM module
    useEffect(() => {
        // Only run auto-start once when both animationManager and settings are ready
        if (animationManager && Object.keys(moduleSettings).length > 0 && !autoStartCompleted) {
            console.log("🔍 Looking for PSS LLM module to auto-start...");
            
            // Find PSS LLM module (try different possible names)
            const pssModule = modulesConfig.modules.find(module => 
                module.name === "PSS LLM" || 
                module.name.toLowerCase().includes("pss") || 
                module.name.toLowerCase().includes("llm") ||
                module.name.toLowerCase().includes("conversation") ||
                module.path.toLowerCase().includes("pss") ||
                module.path.toLowerCase().includes("llm")
            );
            
            if (pssModule) {
                console.log(`✅ Found PSS module: ${pssModule.name}`);
                console.log("🚀 Auto-starting PSS LLM module...");
                
                setTimeout(() => {
                    // Auto-start the module
                    import(`../modules/${pssModule.path}`).then(moduleInstance => {
                        if (!containerRef.current) {
                            console.error('Module container reference is invalid.');
                            setError('Module container reference is invalid for auto-start.');
                            return;
                        }
                        
                        setError(''); // Clear any previous error
                        console.log("🎯 Starting PSS LLM automatically with settings:", moduleSettings[pssModule.name]);
                        
                        // Start the module automatically
                        moduleInstance.start(animationManager, moduleSettings[pssModule.name], containerRef, toast);
                        setAutoStartCompleted(true); // Mark auto-start as completed
                        
                        // toast({
                        //     title: "PSS LLM Auto-Started",
                        //     description: "The conversation system has started automatically",
                        //     status: "success",
                        //     duration: 3000,
                        //     isClosable: true,
                        // });
                        
                    }).catch(err => {
                        console.error(`Failed to auto-load PSS LLM module:`, err);
                        setError(`Failed to auto-start PSS LLM module: ${err.message}`);
                    });
                }, 2000); // 2 second delay to ensure everything is loaded
            } else {
                console.warn("⚠️ PSS LLM module not found for auto-start");
                console.log("Available modules:", modulesConfig.modules.map(m => m.name));
            }
        }
    }, [animationManager, moduleSettings, autoStartCompleted]);

    // Save settings to localStorage
    const saveSettingsToLocalStorage = () => {
        Object.keys(moduleSettings).forEach(moduleName => {
            localStorage.setItem(moduleName, JSON.stringify(moduleSettings[moduleName]));
        });
    };

    const handleSwitchChange = (module, isChecked) => {
        // Save updated settings to localStorage
        saveSettingsToLocalStorage();
        import(`../modules/${module.path}`).then(moduleInstance => {
            if (isChecked) {
                if (!containerRef.current) {
                    console.error('Module container reference is invalid. Unable to start the module.');
                    setError('Module container reference is invalid. Unable to start the module.');
                    return;
                }
                setError(''); // Clear any previous error

                // Start the module and pass the toast function as a prop
                moduleInstance.start(animationManager, moduleSettings[module.name], containerRef, toast);
            } else {
                moduleInstance.stop(animationManager);
            }
        }).catch(err => {
            console.error(`Failed to load the module: ${module.name}`, err);
            setError(`Failed to load the module: ${module.name}`);
        });
    };

    const handleConfigClick = (module) => {
        if (moduleSettings[module.name]) {
            setSelectedModule(module);
            setIsModalOpen(true);
        } else {
            console.error("Settings not found for the selected module.");
            setError("Settings not found for the selected module.");
        }
    };

    const handleModalClose = () => {
        setIsModalOpen(false);
        setSelectedModule(null);
    };

    const handleInputChange = (e) => {
        const { name, value } = e.target;
        setModuleSettings(prevSettings => ({
            ...prevSettings,
            [selectedModule.name]: {
                ...prevSettings[selectedModule.name],
                [name]: value,
            },
        }));
    };

    const handleNumberInputChange = (name, value) => {
        setModuleSettings(prevSettings => ({
            ...prevSettings,
            [selectedModule.name]: {
                ...prevSettings[selectedModule.name],
                [name]: value,
            },
        }));
    };

    const handleSaveConfig = () => {
        saveSettingsToLocalStorage();
        setIsModalOpen(false);
    };

    const toggleMenu = () => {
        setIsMenuOpen(!isMenuOpen);
    };

    return (
        <Box position="fixed" right="1rem" top="1rem" bg="white" p={4} borderRadius="md" boxShadow="lg">
            <Flex justify="space-between" align="center">
                <Text fontSize="xl" mb={4}>Modules</Text>
                <IconButton
                    icon={isMenuOpen ? <ChevronUpIcon /> : <ChevronDownIcon />}
                    onClick={toggleMenu}
                    variant="outline"
                    size="sm"
                />
            </Flex>

            {/* Display error message */}
            {error && (
                <Alert status="error" mb={4}>
                    <AlertIcon />
                    {error}
                </Alert>
            )}

            {/* Show auto-start status */}
            {autoStartCompleted && (
                <Alert status="success" mb={4}>
                    <AlertIcon />
                    PSS LLM started automatically
                </Alert>
            )}

            {isMenuOpen && (
                <Accordion allowMultiple>
                    {modulesConfig.modules.map((module, index) => (
                        <AccordionItem key={index}>
                            <AccordionButton>
                                <Box flex="1" textAlign="left">{module.name}</Box>
                                <AccordionIcon />
                            </AccordionButton>
                            <AccordionPanel pb={4}>
                                <Flex align="center" justify="space-between" mb={2}>
                                    <Tooltip label={module.description} placement="top">
                                        <InfoIcon />
                                    </Tooltip>
                                    <Switch onChange={(e) => handleSwitchChange(module, e.target.checked)} />
                                    <Button size="sm" onClick={() => handleConfigClick(module)}>Config</Button>
                                </Flex>
                            </AccordionPanel>
                        </AccordionItem>
                    ))}
                </Accordion>
            )}

            <Box ref={containerRef} id="module-container" /> {/* Container for the modules */}
            
            {selectedModule && (
                <ConfigModal
                    isOpen={isModalOpen}
                    onClose={handleModalClose}
                    onSave={handleSaveConfig} // Save on button click
                    module={selectedModule}
                    settings={moduleSettings[selectedModule.name]}
                    handleInputChange={handleInputChange}
                    handleNumberInputChange={handleNumberInputChange}
                />
            )}
        </Box>
    );
};

export default ModulesMenu;