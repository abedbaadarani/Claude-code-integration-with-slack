// Get DOM elements
const clickButton = document.getElementById('clickButton');
const congratsMessage = document.getElementById('congratsMessage');

// Add click event listener to the button
clickButton.addEventListener('click', function() {
    // Set the congrats message text
    congratsMessage.textContent = 'Congrats';
    
    // Remove the hidden class to display the message
    congratsMessage.classList.remove('hidden');
});